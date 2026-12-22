'use server';

import { and, eq, isNull, ne } from 'drizzle-orm';
import { refresh, updateTag } from 'next/cache';
import { asUser, db } from '@/lib/db';
import { pgCode } from '@/lib/db/errors';
import {
  canEditLocation,
  contentLibrary,
  EVENTS_TAG,
  isEditor,
} from '@/lib/db/queries';
import { events } from '@/lib/db/schema';
import { describeSync, syncLocation } from '@/lib/eventbrite';
import { EVENT_LIMITS, type EventField, parseEventForm } from '@/lib/events';
import { sanitizeContent } from '@/lib/rich-text';
import { getSession } from '@/lib/session';

export type SaveEventState =
  | { status: 'idle' }
  | { status: 'saved'; message: string }
  | {
      status: 'error';
      message: string;
      errors?: Partial<Record<EventField, string>>;
    };

export type EventActionState =
  { status: 'done'; message: string } | { status: 'error'; message: string };

const NOT_ALLOWED = { status: 'error', message: 'Not allowed.' } as const;

/**
 * Signed-in user id if they may manage events of `locationId` (owners and
 * editors), or of the site (null: editors only). The only gate — no RLS.
 */
async function authorize(locationId: string | null): Promise<string | null> {
  const session = await getSession();
  if (!session) return null;
  if (locationId === null) return (await isEditor()) ? session.user.id : null;
  if (typeof locationId !== 'string') return null;
  return (await canEditLocation(locationId)) ? session.user.id : null;
}

/** The event's location (null = site-wide), or undefined if there's no such event. */
async function eventLocation(eventId: unknown) {
  if (typeof eventId !== 'string') return undefined;
  const [row] = await db
    .select({ location_id: events.location_id })
    .from(events)
    .where(eq(events.id, eventId));
  return row ? row.location_id : undefined;
}

/**
 * SQL: this event, still on `locationId` (re-checked in the write itself).
 * Manual events only unless `imported`: imported ones mirror their source
 * and are never edited, cancelled or deleted here — only hidden.
 */
function sameEvent(
  eventId: string,
  locationId: string | null,
  imported = false,
) {
  return and(
    eq(events.id, eventId),
    locationId === null
      ? isNull(events.location_id)
      : eq(events.location_id, locationId),
    imported ? ne(events.source, 'manual') : eq(events.source, 'manual'),
  );
}

function done(message: string): EventActionState {
  updateTag(EVENTS_TAG);
  refresh();
  return { status: 'done', message };
}

/**
 * Creates (eventId null) or updates an event of `locationId` (null =
 * site-wide). An update must name the event's own location, so an id can't
 * move an event elsewhere. File references in the description are checked
 * against the location's library (none for site-wide events).
 */
export async function saveEvent(
  locationId: string | null,
  eventId: string | null,
  _prev: SaveEventState,
  formData: FormData,
): Promise<SaveEventState> {
  const userId = await authorize(locationId);
  if (!userId) return NOT_ALLOWED;
  if (eventId !== null && typeof eventId !== 'string') return NOT_ALLOWED;

  const parsed = parseEventForm(formData);
  if (!parsed.ok) {
    return {
      status: 'error',
      message: 'Check the highlighted fields.',
      errors: parsed.errors,
    };
  }
  const raw = formData.get('description');
  if (typeof raw === 'string' && raw.length > EVENT_LIMITS.description) {
    return {
      status: 'error',
      message: 'The description is too long. Shorten it.',
    };
  }

  try {
    const saved = await asUser(userId, async (tx) => {
      const files = locationId ? await contentLibrary(tx, locationId) : [];
      const description =
        typeof raw === 'string' ? sanitizeContent(raw, files, 'store') : null;
      const values = { ...parsed.data, description };
      return eventId === null
        ? tx
            .insert(events)
            .values({ ...values, location_id: locationId })
            .returning({ id: events.id })
        : tx
            .update(events)
            .set(values)
            .where(sameEvent(eventId, locationId))
            .returning({ id: events.id });
    });
    if (!saved.length) return NOT_ALLOWED;
  } catch (err) {
    if (pgCode(err).code === '42501') return NOT_ALLOWED;
    throw err;
  }

  updateTag(EVENTS_TAG);
  refresh();
  return {
    status: 'saved',
    message: `${eventId === null ? 'Added' : 'Saved'} “${parsed.data.title}”.`,
  };
}

/** Marks an event cancelled (it stays listed, flagged) or restores it. */
export async function setEventCancelled(
  eventId: string,
  cancelled: boolean,
): Promise<EventActionState> {
  const locationId = await eventLocation(eventId);
  if (locationId === undefined) return NOT_ALLOWED;
  const userId = await authorize(locationId);
  if (!userId) return NOT_ALLOWED;
  try {
    const rows = await asUser(userId, (tx) =>
      tx
        .update(events)
        .set({ cancelled: cancelled === true })
        .where(sameEvent(eventId, locationId))
        .returning({ title: events.title }),
    );
    if (!rows.length) return NOT_ALLOWED;
    return done(
      cancelled
        ? `Cancelled “${rows[0].title}”.`
        : `Restored “${rows[0].title}”.`,
    );
  } catch (err) {
    if (pgCode(err).code === '42501') return NOT_ALLOWED;
    throw err;
  }
}

/** Deletes an event for good. */
export async function deleteEvent(eventId: string): Promise<EventActionState> {
  const locationId = await eventLocation(eventId);
  if (locationId === undefined) return NOT_ALLOWED;
  const userId = await authorize(locationId);
  if (!userId) return NOT_ALLOWED;
  try {
    const rows = await asUser(userId, (tx) =>
      tx
        .delete(events)
        .where(sameEvent(eventId, locationId))
        .returning({ title: events.title }),
    );
    if (!rows.length) return NOT_ALLOWED;
    return done(`Deleted “${rows[0].title}”.`);
  } catch (err) {
    if (pgCode(err).code === '42501') return NOT_ALLOWED;
    throw err;
  }
}

/** Keeps an imported event off the public pages, or shows it again. */
export async function setEventHidden(
  eventId: string,
  hidden: boolean,
): Promise<EventActionState> {
  const locationId = await eventLocation(eventId);
  if (typeof locationId !== 'string') return NOT_ALLOWED;
  const userId = await authorize(locationId);
  if (!userId) return NOT_ALLOWED;
  const rows = await asUser(userId, (tx) =>
    tx
      .update(events)
      .set({ hidden: hidden === true })
      .where(sameEvent(eventId, locationId, true))
      .returning({ title: events.title }),
  );
  if (!rows.length) return NOT_ALLOWED;
  return done(
    hidden
      ? `Hid “${rows[0].title}” from the public pages.`
      : `“${rows[0].title}” is shown again.`,
  );
}

/** "Sync now": re-imports a location's Eventbrite events. */
export async function syncEvents(
  locationId: string,
): Promise<EventActionState> {
  if (typeof locationId !== 'string') return NOT_ALLOWED;
  const userId = await authorize(locationId);
  if (!userId) return NOT_ALLOWED;
  const result = await syncLocation(locationId);
  updateTag(EVENTS_TAG);
  refresh();
  if (!result.ok) return { status: 'error', message: result.error };
  return {
    // A conflict means events are missing here: flag it like an error.
    status: result.conflict ? 'error' : 'done',
    message: `Synced with Eventbrite: ${describeSync(result)}`,
  };
}
