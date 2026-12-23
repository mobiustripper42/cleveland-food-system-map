/**
 * Database schema — source of truth for tables and constraints.
 *
 * TS keys are snake_case on purpose: `$inferSelect` then matches the row shape
 * the app's client code uses, so client types derive from this file.
 *
 * No RLS: the app connects with full access and authorizes in code (isEditor /
 * canEditLocation in queries.ts, before every write). Triggers in the database
 * still record who wrote and guard status, sprout and contact linking.
 *
 * Generate migrations with `npm run db:generate`. Functions, triggers, and
 * the composite FK that Drizzle can't express are hand-written in
 * drizzle/*_baseline (and in later custom migrations).
 */
import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  index,
  integer,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  time,
  timestamp,
  unique,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { user } from './auth-schema.ts';

export * from './auth-schema.ts';

// KSUID generated in Postgres (public.gen_ksuid, see the baseline migration)
// so inserts from Drizzle, scripts, and a SQL console all get one.
const ksuidPk = () =>
  text('id')
    .primaryKey()
    .default(sql`public.gen_ksuid()`);

const createdAt = () =>
  timestamp('created_at', { withTimezone: true, mode: 'string' })
    .notNull()
    .defaultNow();

// All four are owned by the set_audit_fields trigger (baseline migration):
// client-supplied values are overwritten. *_by is the app.user_id that
// asUser() sets, null for writes outside it (KML import, scripts, SQL console).
const audit = {
  created_at: createdAt(),
  updated_at: timestamp('updated_at', { withTimezone: true, mode: 'string' })
    .notNull()
    .defaultNow(),
  created_by: text('created_by').references(() => user.id, {
    onDelete: 'set null',
  }),
  updated_by: text('updated_by').references(() => user.id, {
    onDelete: 'set null',
  }),
};

// Signed in != editor: sign-up is open (email code, password, Google,
// Facebook), so anyone can create a session. Write access and PII require a
// row here. Managed at /admin/editors or `npm run add-editor`.
export const editors = pgTable('editors', {
  user_id: text('user_id')
    .primaryKey()
    .references(() => user.id, { onDelete: 'cascade' }),
  created_at: createdAt(),
});

export const locationCategory = pgEnum('location_category', [
  'garden',
  'farm',
  'market',
]);

// Only `published` is public. New rows default to `draft` so nothing goes
// live by accident. `archived` replaces hard deletes.
export const locationStatus = pgEnum('location_status', [
  'draft',
  'published',
  'archived',
]);

// Whether a community garden has plots open. Null = not specified.
export const plotAvailability = pgEnum('plot_availability', [
  'yes',
  'no',
  'waitlist',
]);

// Benefit programs a market or farm can accept (locations.payment_programs).
// Labels: PAYMENT_PROGRAMS in lib/locations.ts. A new key needs a migration
// (the locations_programs_known check).
export const paymentPrograms = [
  'snap',
  'produce_perks',
  'wic',
  'senior_fmnp',
] as const;

// Editors edit all; owners (location_owners) edit their own, but status and
// sprout are editor-only — the app checks, and the locations_status_editor_only
// and locations_sprout_editor_only triggers reject a change inside asUser()
// from a non-editor. Never deleted.
export const locations = pgTable(
  'locations',
  {
    id: ksuidPk(),
    name: text('name').notNull(),
    category: locationCategory('category').notNull(),
    // Partial ISO date: '1998', '1998-05' or '1998-05-04' (sorts as text).
    established: text('established'),
    status: locationStatus('status').notNull().default('draft'),
    // In the Sprout program. Gardens only (check below); editor-only. A
    // non-editor may only clear it by moving the location out of `garden`.
    sprout: boolean('sprout').notNull().default(false),
    // Plots open? Gardens only (check below); editors and owners set it.
    plots: plotAvailability('plots'),
    // Benefits accepted. Never gardens (check below); editors and owners set
    // it, with the day it was last confirmed (set if and only if any are).
    payment_programs: text('payment_programs')
      .array()
      .$type<(typeof paymentPrograms)[number]>()
      .notNull()
      .default(sql`'{}'::text[]`),
    programs_verified_on: date('programs_verified_on', { mode: 'string' }),
    lat: numeric('lat', { precision: 10, scale: 7, mode: 'number' }),
    lng: numeric('lng', { precision: 10, scale: 7, mode: 'number' }),
    // Split address; formatAddress() (lib/address.ts) joins it for display.
    street: text('street'),
    city: text('city'),
    state: text('state'),
    zip: text('zip'),
    ward: smallint('ward'),
    website: text('website'),
    // External events calendar (any https link), shown on the Events tab.
    events_url: text('events_url'),
    // Derived from events_url on save (lib/eventbrite.ts): set only for an
    // Eventbrite organizer page, whose upcoming events are then imported.
    eventbrite_organizer_id: text('eventbrite_organizer_id'),
    // Rich text (sanitized HTML, lib/rich-text.ts 'location' profile).
    social_links: text('social_links'),
    // Rich text: the location's About section (lib/content-sections.ts).
    // Sanitized HTML; library files referenced by data-file-id, resolved on
    // render (lib/rich-text.ts sanitizeContent). Was `notes` (plain text).
    about: text('about'),
    // Rich text: the location's History section, stored like `about`.
    history: text('history'),
    // Hero image: one of this location's library files (kind = image). The
    // FK (id, profile_file_id) → location_files(location_id, id) ON DELETE
    // SET NULL (profile_file_id) is hand-written in the baseline migration —
    // Drizzle can't express the column list.
    profile_file_id: text('profile_file_id'),
    ...audit,
  },
  (t) => [
    // NULLS NOT DISTINCT so re-importing a market without coordinates
    // upserts instead of inserting a duplicate.
    unique('locations_name_lat_lng_key')
      .on(t.name, t.lat, t.lng)
      .nullsNotDistinct(),
    check('locations_lat_range', sql`${t.lat} between -90 and 90`),
    check('locations_lng_range', sql`${t.lng} between -180 and 180`),
    check(
      'locations_lat_lng_paired',
      sql`(${t.lat} is null) = (${t.lng} is null)`,
    ),
    check(
      'locations_established_format',
      sql`${t.established} ~ '^[0-9]{4}(-(0[1-9]|1[0-2])(-(0[1-9]|[12][0-9]|3[01]))?)?$'`,
    ),
    check(
      'locations_sprout_garden_only',
      sql`not ${t.sprout} or ${t.category} = 'garden'`,
    ),
    check(
      'locations_plots_garden_only',
      sql`${t.plots} is null or ${t.category} = 'garden'`,
    ),
    check(
      'locations_programs_known',
      sql`${t.payment_programs} <@ array['snap', 'produce_perks', 'wic', 'senior_fmnp']::text[]`,
    ),
    check(
      'locations_programs_not_garden',
      sql`cardinality(${t.payment_programs}) = 0 or ${t.category} <> 'garden'`,
    ),
    check(
      'locations_programs_verified',
      sql`(cardinality(${t.payment_programs}) = 0) = (${t.programs_verified_on} is null)`,
    ),
    check('locations_ward_positive', sql`${t.ward} > 0`),
    check('locations_state_format', sql`${t.state} ~ '^[A-Z]{2}$'`),
    check('locations_zip_format', sql`${t.zip} ~ '^[0-9]{5}(-[0-9]{4})?$'`),
    check(
      'locations_eventbrite_organizer_format',
      sql`${t.eventbrite_organizer_id} ~ '^[0-9]{1,20}$'`,
    ),
  ],
);

// Last Eventbrite import per location (lib/eventbrite.ts syncLocation). Its
// own table, no audit columns, so a sync doesn't touch locations.updated_*.
// Editors and owners see it on the edit page; never public.
export const locationEventSyncs = pgTable('location_event_syncs', {
  location_id: text('location_id')
    .primaryKey()
    .references(() => locations.id, { onDelete: 'cascade' }),
  synced_at: timestamp('synced_at', {
    withTimezone: true,
    mode: 'string',
  }).notNull(),
  // Null when the last attempt worked; else why it failed.
  error: text('error'),
});

// Users who may edit one location's content without being editors (e.g. a
// garden's manager). Managed by editors on /locations/[id]/edit.
export const locationOwners = pgTable(
  'location_owners',
  {
    location_id: text('location_id')
      .notNull()
      .references(() => locations.id, { onDelete: 'cascade' }),
    user_id: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    created_at: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.location_id, t.user_id] }),
    index('location_owners_user_id_idx').on(t.user_id),
  ],
);

export const locationFileKind = pgEnum('location_file_kind', [
  'image',
  'document',
]);

// A location's file library in R2 (lib/r2.ts), keyed
// `locations/<location_id>/files/<random>.<ext>` so the bucket browses per
// location (pre-library rows keep their `…/profile/…` keys). Keys are never
// reused. `name` is the editor-facing label — the only column the app updates.
// Editors and that location's owners add, rename, and remove files.
// Content links to files by id (e.g. locations.profile_file_id).
export const locationFiles = pgTable(
  'location_files',
  {
    id: ksuidPk(),
    location_id: text('location_id')
      .notNull()
      .references(() => locations.id, { onDelete: 'cascade' }),
    kind: locationFileKind('kind').notNull(),
    name: text('name').notNull(),
    // Object keys relative to R2_PUBLIC_BASE_URL, not URLs.
    path: text('path').notNull(),
    // Scaled-down copy, images only.
    thumb_path: text('thumb_path'),
    content_type: text('content_type').notNull(),
    bytes: integer('bytes').notNull(),
    width: smallint('width'),
    height: smallint('height'),
    ...audit,
  },
  (t) => [
    index('location_files_location_id_idx').on(t.location_id),
    // Target of the locations.profile_file_id composite FK: a location can
    // only point at its own files.
    unique('location_files_location_id_id_key').on(t.location_id, t.id),
    check('location_files_path_relative', sql`${t.path} !~ '^(/|[a-z]+://)'`),
    check(
      'location_files_thumb_path_relative',
      sql`${t.thumb_path} !~ '^(/|[a-z]+://)'`,
    ),
    check('location_files_bytes_positive', sql`${t.bytes} > 0`),
    check(
      'location_files_name_length',
      sql`char_length(btrim(${t.name})) between 1 and 100`,
    ),
  ],
);

// Open hours for markets/farm stands. One row per weekday per season; a
// market open Wed + Sat has two rows. Times are Cleveland local time.
export const marketSchedules = pgTable(
  'market_schedules',
  {
    id: ksuidPk(),
    location_id: text('location_id')
      .notNull()
      .references(() => locations.id, { onDelete: 'cascade' }),
    // 0 = Sunday … 6 = Saturday, matching JS getDay() and Postgres dow.
    day_of_week: smallint('day_of_week').notNull(),
    opens_at: time('opens_at').notNull(),
    closes_at: time('closes_at').notNull(),
    // Both null = year-round.
    season_start: date('season_start', { mode: 'string' }),
    season_end: date('season_end', { mode: 'string' }),
    notes: text('notes'),
    ...audit,
  },
  (t) => [
    index('market_schedules_location_id_idx').on(t.location_id),
    check(
      'market_schedules_day_of_week_range',
      sql`${t.day_of_week} between 0 and 6`,
    ),
    check('market_schedules_hours_order', sql`${t.closes_at} > ${t.opens_at}`),
    check(
      'market_schedules_season_paired',
      sql`(${t.season_start} is null) = (${t.season_end} is null)`,
    ),
    check(
      'market_schedules_season_order',
      sql`${t.season_end} >= ${t.season_start}`,
    ),
  ],
);

// Where an event came from: typed in here, or imported (a read-only mirror,
// refreshed by lib/eventbrite.ts; the app refuses edits to it).
export const eventSource = pgEnum('event_source', ['manual', 'eventbrite']);

// One-off happenings (a cleanup, a training). Public once saved, if the
// location is published. location_id null = a site-wide event: editor-only
// (the app checks; the events_site_editor_only trigger rejects a non-editor
// inside asUser). Editors and the location's owners edit the rest; hard
// deletes are fine. `description` is stored like locations.about (sanitized
// HTML, library files by data-file-id). Times are instants; the app reads and
// shows them in Cleveland time (lib/events.ts).
export const events = pgTable(
  'events',
  {
    id: ksuidPk(),
    location_id: text('location_id').references(() => locations.id, {
      onDelete: 'cascade',
    }),
    title: text('title').notNull(),
    description: text('description'),
    starts_at: timestamp('starts_at', {
      withTimezone: true,
      mode: 'string',
    }).notNull(),
    ends_at: timestamp('ends_at', {
      withTimezone: true,
      mode: 'string',
    }).notNull(),
    cancelled: boolean('cancelled').notNull().default(false),
    source: eventSource('source').notNull().default('manual'),
    // The source's id (Eventbrite event id); null for manual events.
    external_id: text('external_id'),
    // The event's page at the source (tickets, details).
    external_url: text('external_url'),
    // Imported events only: an editor/owner kept it off the public pages.
    // Syncs never change it.
    hidden: boolean('hidden').notNull().default(false),
    ...audit,
  },
  (t) => [
    unique('events_source_external_id_key').on(t.source, t.external_id),
    check(
      'events_external_id_source',
      sql`(${t.source} = 'manual') = (${t.external_id} is null)`,
    ),
    index('events_starts_at_idx').on(t.starts_at),
    index('events_location_id_starts_at_idx').on(t.location_id, t.starts_at),
    check(
      'events_title_length',
      sql`char_length(btrim(${t.title})) between 1 and 120`,
    ),
    check('events_time_order', sql`${t.ends_at} >= ${t.starts_at}`),
  ],
);

// Manager PII: editors, the contact's own user, and owners of a linked
// location (getPrivateContacts, getLocationForEdit). Owners may edit a contact
// only while it's unclaimed and every location it's on is theirs
// (ownsAllContactLocations in queries.ts).
//
// A contact may belong to a user (user_id), which makes it that user's
// profile. Linking is proof-based and runs outside asUser() only
// (lib/db/contacts.ts): a verified user whose email matches. Once linked
// ("claimed"), owners can't edit it and its email mirrors user.email — the
// contacts_link_guard trigger keeps asUser() writes from setting user_id or
// changing a claimed email.
export const contacts = pgTable(
  'contacts',
  {
    id: ksuidPk(),
    name: text('name'),
    phone: text('phone'),
    email: text('email'),
    user_id: text('user_id').references(() => user.id, {
      onDelete: 'set null',
    }),
    ...audit,
  },
  (t) => [
    // Same person manages several sites in the source data; dedupe on email.
    unique('contacts_email_key').on(t.email),
    // One profile per user.
    unique('contacts_user_id_key').on(t.user_id),
  ],
);

// Editor-managed HTML for fixed page slots (top, footer). Keys are defined in
// code (SECTION_KEYS in lib/sections.ts) and seeded by migration. HTML is
// sanitized on save and again on render. Never deleted: empty html hides it.
export const siteSections = pgTable(
  'site_sections',
  {
    key: text('key').primaryKey(),
    html: text('html').notNull().default(''),
    ...audit,
  },
  (t) => [
    check('site_sections_key_format', sql`${t.key} ~ '^[a-z][a-z0-9_-]*$'`),
  ],
);

// A contact's role on one location. Garden vocabulary only for now — other
// categories use just the primary flag (lib/locations.ts decides who gets which).
export const contactRole = pgEnum('contact_role', [
  'leader',
  'co_leader',
  'volunteer',
  'member',
]);

// A contact on one location, plus how that location lists them. Everything
// is private unless a show_* flag is on: public queries (selectLocations)
// select only the shared values, in SQL. Editors and the location's owners
// attach, detach, and set the listing.
export const locationContacts = pgTable(
  'location_contacts',
  {
    location_id: text('location_id')
      .notNull()
      .references(() => locations.id, { onDelete: 'cascade' }),
    contact_id: text('contact_id')
      .notNull()
      .references(() => contacts.id, { onDelete: 'cascade' }),
    // The one shown in the map panel. At most one per location.
    is_primary: boolean('is_primary').notNull().default(false),
    role: contactRole('role'),
    // Shown instead of contacts.name when set (e.g. "Garden team").
    public_name: text('public_name'),
    show_name: boolean('show_name').notNull().default(false),
    show_email: boolean('show_email').notNull().default(false),
    show_phone: boolean('show_phone').notNull().default(false),
    created_at: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.location_id, t.contact_id] }),
    index('location_contacts_contact_id_idx').on(t.contact_id),
    uniqueIndex('location_contacts_one_primary_idx')
      .on(t.location_id)
      .where(sql`${t.is_primary}`),
  ],
);

// Limits on emails sent (lib/send-limits.ts): contact messages counted per
// sender IP and per recipient, sign-in codes per address, until expires_at. `key` is an HMAC, never the address.
// Expired rows are deleted on the next message.
export const contactLimits = pgTable(
  'contact_limits',
  {
    key: text('key').primaryKey(),
    count: integer('count').notNull(),
    expires_at: timestamp('expires_at', {
      withTimezone: true,
      mode: 'string',
    }).notNull(),
  },
  (t) => [index('contact_limits_expires_at_idx').on(t.expires_at)],
);
