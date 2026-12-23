import 'server-only';
import {
  type AnyColumn,
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNull,
  lt,
  or,
  ne,
  type SQL,
  sql,
} from 'drizzle-orm';
import { cacheLife, cacheTag } from 'next/cache';
import { cache } from 'react';
import { formatAddress } from '@/lib/address';
import {
  CONTENT_SECTION_LABELS,
  CONTENT_SECTIONS,
  type ContentSection,
} from '@/lib/content-sections';
import { getFileLimits } from '@/lib/file-limits';
import { type ContactRole, contactRank } from '@/lib/locations';
import { publicFileUrl } from '@/lib/r2';
import {
  contentFileIds,
  contentPlainText,
  sanitizeContent,
  sanitizeRichTextOrNull,
  shortenLinkText,
} from '@/lib/rich-text';
import { getSession } from '@/lib/session';
import type { Category } from '@/lib/types';

type EventSource = (typeof eventSource.enumValues)[number];
import { db, type Tx } from './index';
import {
  contacts,
  editors,
  events,
  type eventSource,
  locationContacts,
  locationEventSyncs,
  locationFiles,
  locationOwners,
  locations,
  marketSchedules,
  siteSections,
  user,
} from './schema';
import {
  isSectionKey,
  sanitizeSectionHtml,
  SECTION_KEYS,
  type SectionKey,
} from '@/lib/sections';

/** Expire with updateTag() after any write that changes the public map. */
export const LOCATIONS_TAG = 'locations';

// Columns shared by the public and managed lists: no audit or PII columns.
const locationColumns = {
  id: locations.id,
  name: locations.name,
  category: locations.category,
  established: locations.established,
  status: locations.status,
  sprout: locations.sprout,
  plots: locations.plots,
  payment_programs: locations.payment_programs,
  programs_verified_on: locations.programs_verified_on,
  ward: locations.ward,
  lat: locations.lat,
  lng: locations.lng,
  street: locations.street,
  city: locations.city,
  state: locations.state,
  zip: locations.zip,
  website: locations.website,
  events_url: locations.events_url,
  social_links: locations.social_links,
  // Lists only need its text (search); the page renders it (getLocationContent).
  about: locations.about,
};

const scheduleColumns = {
  id: marketSchedules.id,
  location_id: marketSchedules.location_id,
  day_of_week: marketSchedules.day_of_week,
  opens_at: marketSchedules.opens_at,
  closes_at: marketSchedules.closes_at,
  season_start: marketSchedules.season_start,
  season_end: marketSchedules.season_end,
  notes: marketSchedules.notes,
};

const profileColumns = {
  location_id: locationFiles.location_id,
  path: locationFiles.path,
  thumb_path: locationFiles.thumb_path,
  width: locationFiles.width,
  height: locationFiles.height,
};

// The library as the editor sees it (getLocationForEdit).
const libraryColumns = {
  id: locationFiles.id,
  name: locationFiles.name,
  kind: locationFiles.kind,
  path: locationFiles.path,
  thumb_path: locationFiles.thumb_path,
  content_type: locationFiles.content_type,
  bytes: locationFiles.bytes,
  width: locationFiles.width,
  height: locationFiles.height,
  created_at: locationFiles.created_at,
};

/** A library row shaped for the client: public URLs, no R2 keys. */
export function toEditorFile({
  path,
  thumb_path,
  ...f
}: {
  id: string;
  name: string;
  kind: 'image' | 'document';
  path: string;
  thumb_path: string | null;
  content_type: string;
  bytes: number;
  width: number | null;
  height: number | null;
  created_at: string;
}) {
  return {
    ...f,
    url: publicFileUrl(path),
    thumb_url: thumb_path ? publicFileUrl(thumb_path) : null,
  };
}

/**
 * A location's library as sanitizeContent needs it, with public URLs (the
 * 'store' pass recognizes the editor's PDF links by URL). In a write's
 * transaction; the caller checks access.
 */
export async function contentLibrary(tx: Tx, locationId: string) {
  const rows = await tx
    .select({
      id: locationFiles.id,
      kind: locationFiles.kind,
      name: locationFiles.name,
      path: locationFiles.path,
      width: locationFiles.width,
      height: locationFiles.height,
    })
    .from(locationFiles)
    .where(eq(locationFiles.location_id, locationId));
  return rows.map(({ path, ...f }) => ({ ...f, url: publicFileUrl(path) }));
}

/**
 * File id → labels of the content sections (and events) whose stored HTML
 * references it.
 */
function fileUses(
  sections: Record<ContentSection, string | null>,
  eventRows: { title: string; description: string | null }[] = [],
) {
  const uses: Record<string, string[]> = {};
  for (const section of CONTENT_SECTIONS) {
    for (const id of contentFileIds(sections[section])) {
      (uses[id] ??= []).push(CONTENT_SECTION_LABELS[section]);
    }
  }
  for (const e of eventRows) {
    for (const id of new Set(contentFileIds(e.description))) {
      (uses[id] ??= []).push(`Event: ${e.title}`);
    }
  }
  return uses;
}

/** Public URLs for a profile row (thumb falls back to the full image). */
function profileUrls(
  p: { path: string; thumb_path: string | null } | undefined,
) {
  return {
    image_url: p ? publicFileUrl(p.path) : null,
    thumb_url: p ? publicFileUrl(p.thumb_path ?? p.path) : null,
  };
}

/**
 * A location's contacts as the public sees them: only the shared values,
 * picked in SQL so nothing private leaves the database. No ids. Rows that
 * share nothing are dropped.
 */
const publicContactColumns = {
  location_id: locationContacts.location_id,
  is_primary: locationContacts.is_primary,
  role: locationContacts.role,
  name: sql<
    string | null
  >`case when ${locationContacts.show_name} then coalesce(nullif(btrim(${locationContacts.public_name}), ''), ${contacts.name}) end`,
  email: sql<
    string | null
  >`case when ${locationContacts.show_email} then ${contacts.email} end`,
  phone: sql<
    string | null
  >`case when ${locationContacts.show_phone} then ${contacts.phone} end`,
};

export type PublicContact = {
  is_primary: boolean;
  role: ContactRole | null;
  name: string | null;
  email: string | null;
  phone: string | null;
};

/** Selects locations + schedules + profile image + public contacts matching `where`, shaped for the UI. */
async function selectLocations(q: Tx | typeof db, where: SQL) {
  const [rows, schedules, profiles, contactRows] = await Promise.all([
    q
      .select(locationColumns)
      .from(locations)
      .where(where)
      .orderBy(asc(locations.name)),
    q
      .select(scheduleColumns)
      .from(marketSchedules)
      .innerJoin(locations, eq(marketSchedules.location_id, locations.id))
      .where(where)
      .orderBy(asc(marketSchedules.day_of_week), asc(marketSchedules.opens_at)),
    q
      .select(profileColumns)
      .from(locationFiles)
      .innerJoin(locations, eq(locations.profile_file_id, locationFiles.id))
      .where(where),
    q
      .select(publicContactColumns)
      .from(locationContacts)
      .innerJoin(contacts, eq(locationContacts.contact_id, contacts.id))
      .innerJoin(locations, eq(locationContacts.location_id, locations.id))
      .where(
        and(
          where,
          sql`(${locationContacts.show_name} or ${locationContacts.show_email} or ${locationContacts.show_phone})`,
        ),
      ),
  ]);

  const profileBy = new Map(profiles.map((p) => [p.location_id, p]));
  const contactsBy = new Map<string, PublicContact[]>();
  for (const { location_id, ...c } of contactRows) {
    // show_name on a nameless contact: nothing left to show.
    if (!c.name && !c.email && !c.phone) continue;
    let list = contactsBy.get(location_id);
    if (!list) contactsBy.set(location_id, (list = []));
    list.push(c);
  }
  return rows.map(
    ({ street, city, state, zip, social_links, about, ...loc }) => ({
      ...loc,
      about_text: contentPlainText(about),
      social_links: shortenLinkText(
        sanitizeRichTextOrNull(social_links, 'location'),
      ),
      address: formatAddress({ street, city, state, zip }),
      ...profileUrls(profileBy.get(loc.id)),
      schedules: schedules.filter((s) => s.location_id === loc.id),
      contacts: (contactsBy.get(loc.id) ?? []).sort(
        (a, b) =>
          contactRank(loc.category, a) - contactRank(loc.category, b) ||
          (a.name ?? '').localeCompare(b.name ?? ''),
      ),
    }),
  );
}

/** Public map data: published locations + schedules, no audit or PII columns. */
export async function getPublishedLocations() {
  'use cache';
  cacheLife('minutes');
  cacheTag(LOCATIONS_TAG);
  return selectLocations(db, eq(locations.status, 'published'));
}

/**
 * A published location's content sections, rendered (file references
 * resolved against its library). Public; null for anything unpublished.
 */
export async function getLocationContent(id: string) {
  'use cache';
  cacheLife('minutes');
  cacheTag(LOCATIONS_TAG);
  const [[row], fileRows] = await Promise.all([
    db
      .select({ about: locations.about, history: locations.history })
      .from(locations)
      .where(and(eq(locations.id, id), eq(locations.status, 'published'))),
    db
      .select(libraryColumns)
      .from(locationFiles)
      .innerJoin(locations, eq(locationFiles.location_id, locations.id))
      .where(and(eq(locations.id, id), eq(locations.status, 'published'))),
  ]);
  if (!row) return null;
  const files = fileRows.map(toEditorFile);
  return {
    about: sanitizeContent(row.about, files, 'render'),
    history: sanitizeContent(row.history, files, 'render'),
  };
}

/** Expire with updateTag() after any event write. */
export const EVENTS_TAG = 'events';

/** postgres-js timestamptz text ('2026-06-07 13:00:00+00') → ISO. */
const iso = (t: string) => new Date(t).toISOString();

const publicEventColumns = {
  id: events.id,
  title: events.title,
  description: events.description,
  starts_at: events.starts_at,
  ends_at: events.ends_at,
  cancelled: events.cancelled,
  source: events.source,
  external_url: events.external_url,
  location_id: events.location_id,
  location_name: locations.name,
  location_category: locations.category,
};

type PublicEventRow = {
  id: string;
  title: string;
  description: string | null;
  starts_at: string;
  ends_at: string;
  cancelled: boolean;
  source: EventSource;
  external_url: string | null;
  location_id: string | null;
  location_name: string | null;
  location_category: Category | null;
};

/**
 * Event rows → public shape: ISO times, descriptions rendered against each
 * location's library (site-wide events have none). One library query.
 */
async function renderPublicEvents(rows: PublicEventRow[]) {
  const ids = [
    ...new Set(rows.flatMap((r) => (r.location_id ? [r.location_id] : []))),
  ];
  const fileRows = ids.length
    ? await db
        .select({ ...libraryColumns, location_id: locationFiles.location_id })
        .from(locationFiles)
        .where(inArray(locationFiles.location_id, ids))
    : [];
  const filesBy = new Map<string, ReturnType<typeof toEditorFile>[]>();
  for (const { location_id, ...f } of fileRows) {
    let list = filesBy.get(location_id);
    if (!list) filesBy.set(location_id, (list = []));
    list.push(toEditorFile(f));
  }
  return rows.map(
    ({ location_id, location_name, location_category, ...e }) => ({
      ...e,
      starts_at: iso(e.starts_at),
      ends_at: iso(e.ends_at),
      description: sanitizeContent(
        e.description,
        location_id ? (filesBy.get(location_id) ?? []) : [],
        'render',
      ),
      location:
        location_id && location_name && location_category
          ? {
              id: location_id,
              name: location_name,
              category: location_category,
            }
          : null,
    }),
  );
}

/**
 * Events on published locations, plus site-wide ones (no location). Imported
 * events an editor/owner hid stay out.
 */
const publicEventScope = and(
  or(isNull(events.location_id), eq(locations.status, 'published')),
  eq(events.hidden, false),
)!;

/**
 * Upcoming and in-progress events (not yet ended), soonest first, for
 * /events. Public: published locations' and site-wide events only.
 */
export async function getUpcomingEvents() {
  'use cache';
  cacheLife('hours');
  cacheTag(EVENTS_TAG, LOCATIONS_TAG);
  const rows = await db
    .select(publicEventColumns)
    .from(events)
    .leftJoin(locations, eq(events.location_id, locations.id))
    .where(and(publicEventScope, gte(events.ends_at, sql`now()`)))
    .orderBy(asc(events.starts_at), asc(events.id));
  return renderPublicEvents(rows);
}

/**
 * A published location's events: upcoming (soonest first) and the latest
 * past ones (newest first). Public; empty for anything unpublished.
 */
export async function getLocationEvents(id: string) {
  'use cache';
  cacheLife('hours');
  cacheTag(EVENTS_TAG, LOCATIONS_TAG);
  const scope = and(
    eq(events.location_id, id),
    eq(locations.status, 'published'),
    eq(events.hidden, false),
  );
  const [upcoming, past] = await Promise.all([
    db
      .select(publicEventColumns)
      .from(events)
      .innerJoin(locations, eq(events.location_id, locations.id))
      .where(and(scope, gte(events.ends_at, sql`now()`)))
      .orderBy(asc(events.starts_at), asc(events.id)),
    db
      .select(publicEventColumns)
      .from(events)
      .innerJoin(locations, eq(events.location_id, locations.id))
      .where(and(scope, lt(events.ends_at, sql`now()`)))
      .orderBy(desc(events.starts_at), desc(events.id))
      .limit(10),
  ]);
  const rendered = await renderPublicEvents([...upcoming, ...past]);
  return {
    upcoming: rendered.slice(0, upcoming.length),
    past: rendered.slice(upcoming.length),
  };
}

const editorEventColumns = {
  id: events.id,
  title: events.title,
  description: events.description,
  starts_at: events.starts_at,
  ends_at: events.ends_at,
  cancelled: events.cancelled,
  source: events.source,
  external_url: events.external_url,
  hidden: events.hidden,
};

/** Event rows for the editor: ISO times, description rendered (caller checks access). */
function toEditorEvents(
  rows: {
    id: string;
    title: string;
    description: string | null;
    starts_at: string;
    ends_at: string;
    cancelled: boolean;
    source: EventSource;
    external_url: string | null;
    hidden: boolean;
  }[],
  files: ReturnType<typeof toEditorFile>[],
) {
  return rows.map((e) => ({
    ...e,
    starts_at: iso(e.starts_at),
    ends_at: iso(e.ends_at),
    description: sanitizeContent(e.description, files, 'render'),
  }));
}

/** Site-wide events (no location), newest first. Editors only, else null. */
export async function getSiteEventsForEdit() {
  if (!(await isEditor())) return null;
  const rows = await db
    .select(editorEventColumns)
    .from(events)
    .where(isNull(events.location_id))
    .orderBy(desc(events.starts_at), desc(events.id));
  return toEditorEvents(rows, []);
}

/**
 * Draft and archived locations the request may edit — all of them for
 * editors, their own for owners, [] when signed out. Reads the session: never
 * call inside 'use cache'.
 */
export async function getManagedLocations() {
  const access = await getEditAccess();
  const unpublished = ne(locations.status, 'published');
  if (access === 'all') return selectLocations(db, unpublished);
  if (!access.length) return [];
  return selectLocations(db, and(unpublished, inArray(locations.id, access))!);
}

/** Expire with updateTag() after saving a site section. */
export const SECTIONS_TAG = 'site-sections';

/**
 * Sanitized HTML per page slot; missing or empty rows → ''. Public.
 * Cached for the max lifetime (30-day revalidate): saveSection() expires it
 * with updateTag(SECTIONS_TAG). Edits made outside the app (SQL console) won't
 * show until then — redeploy or save from /admin/sections to refresh.
 */
export async function getSiteSections(): Promise<Record<SectionKey, string>> {
  'use cache';
  cacheLife('max');
  cacheTag(SECTIONS_TAG);

  const rows = await db
    .select({ key: siteSections.key, html: siteSections.html })
    .from(siteSections);

  const out = Object.fromEntries(SECTION_KEYS.map((k) => [k, ''])) as Record<
    SectionKey,
    string
  >;
  for (const { key, html } of rows) {
    if (isSectionKey(key)) out[key] = sanitizeSectionHtml(html);
  }
  return out;
}

/** Raw (stored) section HTML for the editor form, or null unless an editor. */
export async function getEditorSections() {
  if (!(await isEditor())) return null;
  const rows = await db
    .select({ key: siteSections.key, html: siteSections.html })
    .from(siteSections);
  return Object.fromEntries(
    SECTION_KEYS.map((k) => [k, rows.find((r) => r.key === k)?.html ?? '']),
  ) as Record<SectionKey, string>;
}

/**
 * Whether the request comes from an editor. Reads the session cookie: never
 * call inside 'use cache'. Deduped per request.
 */
export const isEditor = cache(async (): Promise<boolean> => {
  const userId = (await getSession())?.user.id;
  if (!userId) return false;

  const [editor] = await db
    .select({ user_id: editors.user_id })
    .from(editors)
    .where(eq(editors.user_id, userId));
  return Boolean(editor);
});

/**
 * What a location's contacts keep private: only the values the public page
 * doesn't show, plus a name to say whose they are. Contacts with nothing
 * private are left out. Null unless the request may edit the location — that
 * check is the only thing keeping PII off the page.
 */
export async function getPrivateContacts(locationId: string) {
  if (!(await canEditLocation(locationId))) return null;

  const [[loc], rows] = await Promise.all([
    db
      .select({ category: locations.category })
      .from(locations)
      .where(eq(locations.id, locationId)),
    db
      .select({
        id: contacts.id,
        name: contacts.name,
        phone: contacts.phone,
        email: contacts.email,
        is_primary: locationContacts.is_primary,
        role: locationContacts.role,
        public_name: locationContacts.public_name,
        show_name: locationContacts.show_name,
        show_email: locationContacts.show_email,
        show_phone: locationContacts.show_phone,
      })
      .from(locationContacts)
      .innerJoin(contacts, eq(locationContacts.contact_id, contacts.id))
      .where(eq(locationContacts.location_id, locationId))
      .orderBy(asc(contacts.name)),
  ]);
  if (!loc) return null;

  return rows
    .flatMap((c) => {
      // As publicContactColumns: "Show as" wins over the real name.
      const listedAs = c.show_name ? c.public_name?.trim() || c.name : null;
      const email = c.show_email ? null : c.email;
      const phone = c.show_phone ? null : c.phone;
      const namePrivate = Boolean(c.name) && c.name !== listedAs;
      if (!namePrivate && !email && !phone) return [];
      return [
        {
          id: c.id,
          is_primary: c.is_primary,
          role: c.role,
          name: c.name ?? listedAs,
          /** The public "Show as" name, when it hides the real one. */
          listed_as: namePrivate ? listedAs : null,
          email,
          phone,
        },
      ];
    })
    .sort(
      (a, b) => contactRank(loc.category, a) - contactRank(loc.category, b),
    );
}

/** Editors with their account name/email, or null unless an editor. */
export async function getEditors() {
  if (!(await isEditor())) return null;
  return db
    .select({
      user_id: editors.user_id,
      name: user.name,
      email: user.email,
      created_at: editors.created_at,
    })
    .from(editors)
    .innerJoin(user, eq(editors.user_id, user.id))
    .orderBy(asc(user.email));
}

/**
 * Which locations the request may edit: 'all' for editors, else the ids it
 * owns ([] when signed out). Reads the session: never call inside 'use cache'.
 * Hiding edit links is UX — the edit page and updateLocation check again.
 */
export const getEditAccess = cache(async (): Promise<'all' | string[]> => {
  const userId = (await getSession())?.user.id;
  if (!userId) return [];
  if (await isEditor()) return 'all';
  const rows = await db
    .select({ id: locationOwners.location_id })
    .from(locationOwners)
    .where(eq(locationOwners.user_id, userId));
  return rows.map((r) => r.id);
});

/**
 * Whether the app may let this request write to location `id`: editors any,
 * owners their own. The only gate on location writes — there is no RLS.
 */
export async function canEditLocation(id: string): Promise<boolean> {
  const access = await getEditAccess();
  return access === 'all' || access.includes(id);
}

/**
 * SQL: the contact is on at least one location, and `userId` owns every
 * location it's on. With `contacts.user_id is null`, it's the rule for an
 * owner (non-editor) editing a contact — editing a shared contact would change
 * other sites' listings, and a claimed one belongs to its user.
 */
export function ownsAllContactLocations(
  contactId: AnyColumn | SQL | string,
  userId: string,
): SQL {
  return sql`(exists (
      select 1 from ${locationContacts} lc where lc.contact_id = ${contactId}
    ) and not exists (
      select 1 from ${locationContacts} lc
      where lc.contact_id = ${contactId}
        and not exists (
          select 1 from ${locationOwners} o
          where o.location_id = lc.location_id and o.user_id = ${userId}
        )
    ))`;
}

/**
 * SQL: an owner (non-editor) may make this `contacts` row's own details
 * public: it's their own, or one they may edit.
 */
export const ownerMayPublish = (userId: string) =>
  sql<boolean>`(${contacts.user_id} is not distinct from ${userId} or (${contacts.user_id} is null and ${ownsAllContactLocations(contacts.id, userId)}))`;

/** How a location lists one contact (location_contacts columns). */
export type ContactListing = {
  is_primary: boolean;
  role: ContactRole | null;
  public_name: string | null;
  show_name: boolean;
  show_email: boolean;
  show_phone: boolean;
};

/** One person on the edit page: a linked contact, an owner, or both. */
export type LocationPersonRow = {
  key: string;
  name: string | null;
  email: string | null;
  phone: string | null;
  /** Set when attached via location_contacts. */
  contact: {
    id: string;
    claimed: boolean;
    editable: boolean;
    /** May turn on showing their real name, email, and phone. */
    publishable: boolean;
    listing: ContactListing;
  } | null;
  /** Set when in location_owners (only ever listed for editors). */
  owner: { user_id: string } | null;
};

/** Merges contacts and owners into one list, joined on contacts.user_id. */
function mergePeople(
  category: Category,
  contactRows: ({
    id: string;
    name: string | null;
    phone: string | null;
    email: string | null;
    user_id: string | null;
    editable: boolean;
    publishable: boolean;
  } & ContactListing)[],
  ownerRows: { user_id: string; name: string; email: string }[],
): LocationPersonRow[] {
  const byUser = new Map<string, LocationPersonRow>();
  const people = contactRows.map((c) => {
    const person: LocationPersonRow = {
      key: `c:${c.id}`,
      name: c.name,
      email: c.email,
      phone: c.phone,
      contact: {
        id: c.id,
        claimed: c.user_id != null,
        editable: c.editable,
        publishable: c.publishable,
        listing: {
          is_primary: c.is_primary,
          role: c.role,
          public_name: c.public_name,
          show_name: c.show_name,
          show_email: c.show_email,
          show_phone: c.show_phone,
        },
      },
      owner: null,
    };
    if (c.user_id) byUser.set(c.user_id, person);
    return person;
  });
  for (const o of ownerRows) {
    const match = byUser.get(o.user_id);
    if (match) {
      match.owner = { user_id: o.user_id };
    } else {
      people.push({
        key: `u:${o.user_id}`,
        name: o.name && o.name !== o.email ? o.name : null,
        email: o.email,
        phone: null,
        contact: null,
        owner: { user_id: o.user_id },
      });
    }
  }
  const label = (p: LocationPersonRow) =>
    (p.name ?? p.email ?? '').toLowerCase();
  // Contacts by rank (primary, then role), owner-only rows last.
  const rank = (p: LocationPersonRow) =>
    p.contact ? contactRank(category, p.contact.listing) : 100;
  return people.sort(
    (a, b) => rank(a) - rank(b) || label(a).localeCompare(label(b)),
  );
}

/**
 * The full row (any status) for the edit form, or null if the caller can't
 * edit it (editors any, owners their own). Owners are listed for editors only.
 */
export async function getLocationForEdit(id: string) {
  const session = await getSession();
  if (!session || !(await canEditLocation(id))) return null;
  const editor = await isEditor();

  const [[row], fileRows, contactRows, eventRows, hours] = await Promise.all([
    db
      .select({
        id: locations.id,
        name: locations.name,
        category: locations.category,
        established: locations.established,
        status: locations.status,
        sprout: locations.sprout,
        plots: locations.plots,
        payment_programs: locations.payment_programs,
        programs_verified_on: locations.programs_verified_on,
        lat: locations.lat,
        lng: locations.lng,
        street: locations.street,
        city: locations.city,
        state: locations.state,
        zip: locations.zip,
        ward: locations.ward,
        website: locations.website,
        events_url: locations.events_url,
        eventbrite_organizer_id: locations.eventbrite_organizer_id,
        social_links: locations.social_links,
        about: locations.about,
        history: locations.history,
        profile_file_id: locations.profile_file_id,
        synced_at: locationEventSyncs.synced_at,
        sync_error: locationEventSyncs.error,
      })
      .from(locations)
      .leftJoin(
        locationEventSyncs,
        eq(locationEventSyncs.location_id, locations.id),
      )
      .where(eq(locations.id, id)),
    db
      .select(libraryColumns)
      .from(locationFiles)
      .where(eq(locationFiles.location_id, id))
      .orderBy(desc(locationFiles.created_at), desc(locationFiles.id)),
    db
      .select({
        id: contacts.id,
        name: contacts.name,
        phone: contacts.phone,
        email: contacts.email,
        user_id: contacts.user_id,
        is_primary: locationContacts.is_primary,
        role: locationContacts.role,
        public_name: locationContacts.public_name,
        show_name: locationContacts.show_name,
        show_email: locationContacts.show_email,
        show_phone: locationContacts.show_phone,
        // Same rule saveContact enforces; editors may edit any contact.
        editable: editor
          ? sql<boolean>`true`
          : sql<boolean>`(${contacts.user_id} is null and ${ownsAllContactLocations(contacts.id, session.user.id)})`,
        publishable: editor
          ? sql<boolean>`true`
          : ownerMayPublish(session.user.id),
      })
      .from(locationContacts)
      .innerJoin(contacts, eq(locationContacts.contact_id, contacts.id))
      .where(eq(locationContacts.location_id, id)),
    db
      .select(editorEventColumns)
      .from(events)
      .where(eq(events.location_id, id))
      .orderBy(desc(events.starts_at), desc(events.id)),
    db
      .select(scheduleColumns)
      .from(marketSchedules)
      .where(eq(marketSchedules.location_id, id))
      .orderBy(asc(marketSchedules.day_of_week), asc(marketSchedules.opens_at)),
  ]);
  if (!row) return null;

  // Account emails: editors only.
  const ownerRows = editor
    ? await db
        .select({ user_id: user.id, name: user.name, email: user.email })
        .from(locationOwners)
        .innerJoin(user, eq(locationOwners.user_id, user.id))
        .where(eq(locationOwners.location_id, id))
    : [];

  const {
    profile_file_id,
    about,
    history,
    eventbrite_organizer_id,
    synced_at,
    sync_error,
    ...location
  } = row;
  const files = fileRows.map(toEditorFile);
  return {
    location,
    schedules: hours,
    // Rich-text sections, rendered so the editor shows the images; kept out of
    // `location` so saving one doesn't remount the Details form.
    content: {
      about: sanitizeContent(about, files, 'render'),
      history: sanitizeContent(history, files, 'render'),
    },
    fileUses: fileUses({ about, history }, eventRows),
    events: toEditorEvents(eventRows, files),
    // Eventbrite import state; null when the events link isn't Eventbrite.
    eventbrite: eventbrite_organizer_id
      ? {
          synced_at: synced_at ? iso(synced_at) : null,
          error: sync_error,
        }
      : null,
    // Splits upcoming from past the same way on server and client.
    now: new Date().toISOString(),
    files,
    profileFileId: profile_file_id,
    fileLimits: getFileLimits(),
    editor,
    people: mergePeople(row.category, contactRows, ownerRows),
  };
}

/** The signed-in user's own contact (their profile), or null. */
export async function getOwnContact(userId: string) {
  const [row] = await db
    .select({
      id: contacts.id,
      name: contacts.name,
      phone: contacts.phone,
      email: contacts.email,
    })
    .from(contacts)
    .where(eq(contacts.user_id, userId));
  return row ?? null;
}

/**
 * Where a contact-form message about this location goes: its primary
 * contact's email, shared publicly or not. Published locations only. The
 * private email goes only to the mailer in
 * app/(site)/contact/actions.ts, never to a page or the client.
 */
export async function getContactRecipient(
  locationId: string,
): Promise<string | null> {
  const [row] = await db
    .select({ email: contacts.email })
    .from(locationContacts)
    .innerJoin(contacts, eq(locationContacts.contact_id, contacts.id))
    .innerJoin(locations, eq(locationContacts.location_id, locations.id))
    .where(
      and(
        eq(locationContacts.location_id, locationId),
        eq(locationContacts.is_primary, true),
        eq(locations.status, 'published'),
        sql`nullif(btrim(${contacts.email}), '') is not null`,
      ),
    )
    .limit(1);
  return row?.email ?? null;
}

/**
 * Every editor's verified email: contact-form fallback when a location has no
 * primary contact, and the recipient for general messages. Mailer-only, like
 * getContactRecipient.
 */
export async function getEditorEmails(): Promise<string[]> {
  const rows = await db
    .select({ email: user.email })
    .from(editors)
    .innerJoin(user, eq(editors.user_id, user.id))
    .where(eq(user.emailVerified, true));
  return rows.map((r) => r.email);
}
