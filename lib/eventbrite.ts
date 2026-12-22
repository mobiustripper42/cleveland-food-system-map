import 'server-only';
import {
  and,
  eq,
  gt,
  inArray,
  isNotNull,
  ne,
  notInArray,
  sql,
} from 'drizzle-orm';
import { db } from '@/lib/db';
import { events, locationEventSyncs, locations } from '@/lib/db/schema';
import { EVENT_LIMITS } from '@/lib/events';
import { sanitizeContent } from '@/lib/rich-text';

/**
 * Eventbrite import: a location whose events link is an Eventbrite organizer
 * page (locations.eventbrite_organizer_id) gets that organizer's upcoming
 * public events as read-only rows (events.source = 'eventbrite'), refreshed
 * on link save, "Sync now", and the cron route.
 *
 * One site token (EVENTBRITE_TOKEN, any Eventbrite account) reads any
 * organizer's *upcoming* public events; past ones never come back from the
 * list, so rows that have ended are left as history. An upcoming row missing
 * from the list is looked up by id to learn why (cancelled, unpublished, gone).
 *
 * Writes run on plain `db` (no asUser): a sync is the system mirroring
 * Eventbrite, so `*_by` stays null. Callers authorize first.
 */

const API = 'https://www.eventbriteapi.com/v3';
const TIMEOUT_MS = 10_000;
/** 50 a page: plenty for a garden; stops a runaway organizer. */
const MAX_PAGES = 5;

class EventbriteError extends Error {}

type EbEvent = {
  id: string;
  name?: { text?: string | null } | null;
  summary?: string | null;
  url?: string | null;
  start?: { utc?: string | null } | null;
  end?: { utc?: string | null } | null;
  status?: string | null;
  listed?: boolean | null;
  is_series_parent?: boolean | null;
  organizer_id?: string | null;
};

/**
 * GET from the API: the body, or null for 404 — and, with `goneIfDenied`,
 * for 403/410 too (a single event made private or removed). Other failures
 * throw EventbriteError.
 */
async function ebGet<T>(
  path: string,
  { goneIfDenied = false } = {},
): Promise<T | null> {
  const token = process.env.EVENTBRITE_TOKEN;
  if (!token) {
    throw new EventbriteError(
      'Eventbrite import isn’t set up on this site (no EVENTBRITE_TOKEN).',
    );
  }
  let res: Response;
  try {
    res = await fetch(`${API}${path}`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: 'no-store',
    });
  } catch {
    throw new EventbriteError('Eventbrite didn’t respond. Try again later.');
  }
  if (res.status === 404) return null;
  if (goneIfDenied && (res.status === 403 || res.status === 410)) return null;
  if (res.status === 401) {
    throw new EventbriteError('The site’s Eventbrite token was refused.');
  }
  if (res.status === 429) {
    throw new EventbriteError('Eventbrite is rate-limiting us. Try again later.');
  }
  if (!res.ok) {
    throw new EventbriteError(
      `Eventbrite returned an error (${res.status}). Try again later.`,
    );
  }
  return (await res.json()) as T;
}

/** The organizer's upcoming public events, or null if there's no such organizer. */
async function fetchOrganizerEvents(organizerId: string) {
  const found: EbEvent[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const body = await ebGet<{
      events?: EbEvent[];
      pagination?: { has_more_items?: boolean };
    }>(`/organizers/${organizerId}/events/?status=live&page=${page}`);
    if (!body) return page === 1 ? null : found;
    found.push(...(body.events ?? []));
    if (!body.pagination?.has_more_items) break;
  }
  return found;
}

const escapeHtml = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ]!,
  );

/**
 * An Eventbrite event → our columns, or null if it shouldn't be listed
 * (unlisted, draft, a series parent, or missing times). The list only carries
 * the short summary; the full description stays on Eventbrite (linked).
 */
function toRow(e: EbEvent) {
  if (!e.id || !/^\d{1,20}$/.test(e.id)) return null;
  if (e.listed === false || e.is_series_parent) return null;
  if (e.status === 'draft' || e.status === 'deleted') return null;
  const starts = e.start?.utc ? new Date(e.start.utc) : null;
  const ends = e.end?.utc ? new Date(e.end.utc) : null;
  if (!starts || !ends || isNaN(+starts) || isNaN(+ends)) return null;
  const title =
    (e.name?.text ?? '').trim().slice(0, EVENT_LIMITS.title).trim() ||
    'Untitled event';
  const summary = e.summary?.trim();
  let url: string | null = null;
  try {
    const u = new URL(e.url ?? '');
    if (u.protocol === 'https:' && /(^|\.)eventbrite\./.test(u.hostname)) {
      url = u.toString();
    }
  } catch {}
  return {
    external_id: e.id,
    external_url: url,
    title,
    description: summary
      ? sanitizeContent(`<p>${escapeHtml(summary)}</p>`, [], 'store')
      : null,
    starts_at: starts.toISOString(),
    ends_at: (ends < starts ? starts : ends).toISOString(),
    cancelled: e.status === 'canceled',
  };
}

export type SyncResult =
  | {
      ok: true;
      added: number;
      updated: number;
      removed: number;
      /** Events another location already imported (same organizer). */
      conflict: string | null;
    }
  | { ok: false; error: string };

async function recordSync(locationId: string, error: string | null) {
  const synced_at = new Date().toISOString();
  await db
    .insert(locationEventSyncs)
    .values({ location_id: locationId, synced_at, error })
    .onConflictDoUpdate({
      target: locationEventSyncs.location_id,
      set: { synced_at, error },
    });
}

/** This location's imported events that haven't ended yet. */
const upcomingImported = (locationId: string) =>
  and(
    eq(events.location_id, locationId),
    eq(events.source, 'eventbrite'),
    gt(events.ends_at, sql`now()`),
  );

/**
 * Brings a location's imported events in line with its Eventbrite organizer.
 * No organizer (link removed or not Eventbrite): drops the upcoming imported
 * events and the sync record. Never touches manual events, rows of other
 * locations, or `hidden`. Caller authorizes and expires EVENTS_TAG if
 * anything changed.
 */
export async function syncLocation(locationId: string): Promise<SyncResult> {
  const [loc] = await db
    .select({ organizer: locations.eventbrite_organizer_id })
    .from(locations)
    .where(eq(locations.id, locationId));
  if (!loc) return { ok: false, error: 'No such location.' };

  if (!loc.organizer) {
    const removed = await db.transaction(async (tx) => {
      const rows = await tx
        .delete(events)
        .where(upcomingImported(locationId))
        .returning({ id: events.id });
      await tx
        .delete(locationEventSyncs)
        .where(eq(locationEventSyncs.location_id, locationId));
      return rows.length;
    });
    return { ok: true, added: 0, updated: 0, removed, conflict: null };
  }

  try {
    const feed = await fetchOrganizerEvents(loc.organizer);
    if (!feed) {
      throw new EventbriteError(
        'Eventbrite has no organizer at that link. Check the events link.',
      );
    }
    const listed = feed.flatMap((e) => toRow(e) ?? []);
    const feedIds = listed.map((r) => r.external_id);

    // An event belongs to one location (unique source + external_id): the
    // location that imported it first keeps it. Say so instead of silently
    // importing nothing.
    const taken = feedIds.length
      ? await db
          .select({ external_id: events.external_id, name: locations.name })
          .from(events)
          .innerJoin(locations, eq(events.location_id, locations.id))
          .where(
            and(
              eq(events.source, 'eventbrite'),
              inArray(events.external_id, feedIds),
              ne(events.location_id, locationId),
            ),
          )
      : [];
    const takenIds = new Set(taken.map((t) => t.external_id));
    const rows = listed.filter((r) => !takenIds.has(r.external_id));
    const owners = [...new Set(taken.map((t) => t.name))];
    const conflict = taken.length
      ? `${taken.length} of this organizer’s events ${taken.length === 1 ? 'is' : 'are'} already imported by ${owners.join(', ')}, so ${taken.length === 1 ? 'it isn’t' : 'they aren’t'} listed here. Remove the Eventbrite link there to move them.`
      : null;

    // Upcoming rows gone from the list: ask Eventbrite about each one.
    const missing = await db
      .select({ external_id: events.external_id })
      .from(events)
      .where(
        and(
          upcomingImported(locationId),
          isNotNull(events.external_id),
          feedIds.length ? notInArray(events.external_id, feedIds) : undefined,
        ),
      );
    // Gone, private, unlisted, or another organizer's (the link changed):
    // drop. A lookup that merely fails keeps the row for the next sync, so
    // one bad event can't block the location's sync.
    const drop: string[] = [];
    for (const { external_id } of missing) {
      let e: EbEvent | null;
      try {
        e = await ebGet<EbEvent>(`/events/${external_id}/`, {
          goneIfDenied: true,
        });
      } catch (err) {
        if (err instanceof EventbriteError) continue;
        throw err;
      }
      const row = e && e.organizer_id === loc.organizer ? toRow(e) : null;
      if (row) rows.push(row);
      else drop.push(external_id!);
    }

    const counts = await db.transaction(async (tx) => {
      let added = 0;
      let updated = 0;
      for (const r of rows) {
        const [res] = await tx
          .insert(events)
          .values({ ...r, location_id: locationId, source: 'eventbrite' })
          .onConflictDoUpdate({
            target: [events.source, events.external_id],
            set: {
              title: sql`excluded.title`,
              description: sql`excluded.description`,
              starts_at: sql`excluded.starts_at`,
              ends_at: sql`excluded.ends_at`,
              cancelled: sql`excluded.cancelled`,
              external_url: sql`excluded.external_url`,
            },
            // Another location linking the same organizer keeps its rows;
            // unchanged rows aren't rewritten (no audit churn).
            setWhere: sql`${events.location_id} = ${locationId} and (${events.title}, ${events.description}, ${events.starts_at}, ${events.ends_at}, ${events.cancelled}, ${events.external_url}) is distinct from (excluded.title, excluded.description, excluded.starts_at, excluded.ends_at, excluded.cancelled, excluded.external_url)`,
          })
          .returning({ inserted: sql<boolean>`xmax = 0` });
        if (res?.inserted) added++;
        else if (res) updated++;
      }
      const removed = drop.length
        ? (
            await tx
              .delete(events)
              .where(
                and(
                  upcomingImported(locationId),
                  inArray(events.external_id, drop),
                ),
              )
              .returning({ id: events.id })
          ).length
        : 0;
      return { added, updated, removed };
    });
    await recordSync(locationId, conflict);
    return { ok: true, ...counts, conflict };
  } catch (err) {
    if (!(err instanceof EventbriteError)) throw err;
    await recordSync(locationId, err.message);
    return { ok: false, error: err.message };
  }
}

/** Published locations with an Eventbrite organizer (the cron's list). */
export async function syncableLocationIds() {
  const rows = await db
    .select({ id: locations.id })
    .from(locations)
    .where(
      and(
        isNotNull(locations.eventbrite_organizer_id),
        eq(locations.status, 'published'),
      ),
    );
  return rows.map((r) => r.id);
}

/** "3 added, 1 updated" — for status messages. */
export function describeSync(r: Extract<SyncResult, { ok: true }>) {
  const parts = [
    r.added && `${r.added} added`,
    r.updated && `${r.updated} updated`,
    r.removed && `${r.removed} removed`,
  ].filter(Boolean);
  const summary = `${parts.length ? parts.join(', ') : 'no changes'}.`;
  return r.conflict ? `${summary} ${r.conflict}` : summary;
}
