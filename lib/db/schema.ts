/**
 * Database schema — source of truth for tables, constraints, and RLS policies.
 *
 * TS keys are snake_case on purpose: `$inferSelect` then matches the row shape
 * the app's client code uses, so client types derive from this file.
 *
 * Generate migrations with `npm run db:generate`. Functions, triggers, and
 * grants that Drizzle can't express live in the custom migrations under drizzle/.
 */
import { type SQL, sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  boolean,
  check,
  date,
  index,
  integer,
  numeric,
  pgEnum,
  pgPolicy,
  pgRole,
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

// Every app query runs as the DATABASE_URL owner, which bypasses RLS.
// asUser() (index.ts) drops to this role for user-initiated writes and sets
// app.user_id, which public.current_user_id() reads. Created in the
// auth_prep custom migration so it works on any Postgres, not just Supabase.
const appUser = pgRole('app_user').existing();
const currentUserId = sql`(select public.current_user_id())`;

// KSUID generated in Postgres (public.gen_ksuid, see custom migration) so
// inserts from Drizzle, scripts, and a SQL console all get one.
const ksuidPk = () =>
  text('id')
    .primaryKey()
    .default(sql`public.gen_ksuid()`);

const createdAt = () =>
  timestamp('created_at', { withTimezone: true, mode: 'string' })
    .notNull()
    .defaultNow();

// All four are owned by the set_audit_fields trigger (see custom migration):
// client-supplied values are overwritten, so they can't be spoofed via the API.
// *_by is null for writes outside asUser() (KML import, scripts, SQL console).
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

// Signed in != editor: sign-up is open (email code, password, Google, Facebook), so anyone can create a
// session. Write access and PII require a row in `editors`.
const isEditor = sql`exists (select 1 from public.editors where user_id = ${currentUserId})`;
// Same check for policies on editors itself (see editors_admin migration).
const editorFn = sql`(select public.is_editor())`;

const editorWritePolicies = (table: string) => [
  pgPolicy(`${table}_select_editor`, {
    for: 'select',
    to: appUser,
    using: isEditor,
  }),
  pgPolicy(`${table}_insert_editor`, {
    for: 'insert',
    to: appUser,
    withCheck: isEditor,
  }),
  pgPolicy(`${table}_update_editor`, {
    for: 'update',
    to: appUser,
    using: isEditor,
    withCheck: isEditor,
  }),
];

// Referenced by name (not the Drizzle table) because locations is declared
// before location_owners.
const ownsLocation = (locationId: AnyPgColumn | SQL) =>
  sql`exists (select 1 from public.location_owners o where o.location_id = ${locationId} and o.user_id = ${currentUserId})`;

const editorDeletePolicy = (table: string) =>
  pgPolicy(`${table}_delete_editor`, {
    for: 'delete',
    to: appUser,
    using: isEditor,
  });

export const editors = pgTable.withRLS(
  'editors',
  {
    user_id: text('user_id')
      .primaryKey()
      .references(() => user.id, { onDelete: 'cascade' }),
    created_at: createdAt(),
  },
  () => [
    // Read-own-row; this is what lets `isEditor` resolve inside other tables'
    // policies.
    pgPolicy('editors_select_self', {
      for: 'select',
      to: appUser,
      using: sql`user_id = ${currentUserId}`,
    }),
    // Editors manage editors (/admin/editors; `npm run add-editor` still works
    // as owner). Policies here can't subquery editors (infinite recursion), so
    // they call the security-definer public.is_editor() (editors_admin migration).
    pgPolicy('editors_select_editor', {
      for: 'select',
      to: appUser,
      using: editorFn,
    }),
    pgPolicy('editors_insert_editor', {
      for: 'insert',
      to: appUser,
      withCheck: editorFn,
    }),
    // No removing yourself — so the last editor can never be removed.
    pgPolicy('editors_delete_editor', {
      for: 'delete',
      to: appUser,
      using: sql`${editorFn} and user_id <> ${currentUserId}`,
    }),
  ],
);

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

export const locations = pgTable.withRLS(
  'locations',
  {
    id: ksuidPk(),
    name: text('name').notNull(),
    category: locationCategory('category').notNull(),
    status: locationStatus('status').notNull().default('draft'),
    lat: numeric('lat', { precision: 10, scale: 7, mode: 'number' }),
    lng: numeric('lng', { precision: 10, scale: 7, mode: 'number' }),
    // Split address; formatAddress() (lib/address.ts) joins it for display.
    street: text('street'),
    city: text('city'),
    state: text('state'),
    zip: text('zip'),
    ward: smallint('ward'),
    website: text('website'),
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
    // SET NULL (profile_file_id) lives in the location_file_library custom
    // migration — Drizzle can't express the column list.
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
    check('locations_ward_positive', sql`${t.ward} > 0`),
    check('locations_state_format', sql`${t.state} ~ '^[A-Z]{2}$'`),
    check('locations_zip_format', sql`${t.zip} ~ '^[0-9]{5}(-[0-9]{4})?$'`),

    pgPolicy('locations_select_public', {
      for: 'select',
      to: appUser,
      using: sql`${t.status} = 'published'`,
    }),
    ...editorWritePolicies('locations'),
    // Owners (location_owners) read and edit their own rows. Status changes
    // stay editor-only: the locations_status_editor_only trigger enforces it,
    // since a policy can't compare old and new values.
    pgPolicy('locations_select_owner', {
      for: 'select',
      to: appUser,
      using: ownsLocation(t.id),
    }),
    pgPolicy('locations_update_owner', {
      for: 'update',
      to: appUser,
      using: ownsLocation(t.id),
      withCheck: ownsLocation(t.id),
    }),
    // No delete policy: set status = 'archived' instead.
  ],
);

// Users who may edit one location's content without being editors (e.g. a
// garden's manager). Managed by editors on /locations/[id]/edit.
export const locationOwners = pgTable.withRLS(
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
    // Own rows: what lets ownsLocation resolve inside locations' policies.
    pgPolicy('location_owners_select_self', {
      for: 'select',
      to: appUser,
      using: sql`${t.user_id} = ${currentUserId}`,
    }),
    pgPolicy('location_owners_select_editor', {
      for: 'select',
      to: appUser,
      using: isEditor,
    }),
    pgPolicy('location_owners_insert_editor', {
      for: 'insert',
      to: appUser,
      withCheck: isEditor,
    }),
    editorDeletePolicy('location_owners'),
  ],
);

export const locationFileKind = pgEnum('location_file_kind', [
  'image',
  'document',
]);

// A location's file library in R2 (lib/r2.ts), keyed
// `locations/<location_id>/files/<random>.<ext>` so the bucket browses per
// location (pre-library rows keep their `…/profile/…` keys). Keys are never
// reused. `name` is the editor-facing label — the only updatable column.
// Content links to files by id (e.g. locations.profile_file_id).
export const locationFiles = pgTable.withRLS(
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

    // Visible exactly when the parent location is (RLS on locations applies
    // inside the subquery).
    pgPolicy('location_files_select_public', {
      for: 'select',
      to: appUser,
      using: sql`exists (select 1 from public.locations l where l.id = ${t.location_id})`,
    }),
    // Editors and that location's owners add, rename, and remove files.
    // Update is granted on `name` only (location_file_library migration).
    pgPolicy('location_files_insert_manager', {
      for: 'insert',
      to: appUser,
      withCheck: sql`${isEditor} or ${ownsLocation(t.location_id)}`,
    }),
    pgPolicy('location_files_update_manager', {
      for: 'update',
      to: appUser,
      using: sql`${isEditor} or ${ownsLocation(t.location_id)}`,
      withCheck: sql`${isEditor} or ${ownsLocation(t.location_id)}`,
    }),
    pgPolicy('location_files_delete_manager', {
      for: 'delete',
      to: appUser,
      using: sql`${isEditor} or ${ownsLocation(t.location_id)}`,
    }),
  ],
);

// Open hours for markets/farm stands. One row per weekday per season; a
// market open Wed + Sat has two rows. Times are Cleveland local time.
export const marketSchedules = pgTable.withRLS(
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

    // Visible exactly when the parent location is (RLS on locations applies
    // inside the subquery).
    pgPolicy('market_schedules_select_public', {
      for: 'select',
      to: appUser,
      using: sql`exists (select 1 from public.locations l where l.id = ${t.location_id})`,
    }),
    ...editorWritePolicies('market_schedules'),
    editorDeletePolicy('market_schedules'),
  ],
);

// Manager PII: editors, the contact's own user, and owners of a linked
// location. getEditorContacts() applies the editor rule for the owner-role
// reads that bypass RLS.
//
// A contact may belong to a user (user_id), which makes it that user's
// profile. Linking is proof-based and runs as the owner role only
// (lib/db/contacts.ts): a verified user whose email matches. Once linked
// ("claimed"), owners can't edit it and its email mirrors user.email — the
// contacts_link_guard trigger keeps app_user from setting user_id or changing
// a claimed email.
export const contacts = pgTable.withRLS(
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
    ...editorWritePolicies('contacts'),
    editorDeletePolicy('contacts'),
    pgPolicy('contacts_select_self', {
      for: 'select',
      to: appUser,
      using: sql`${t.user_id} = ${currentUserId}`,
    }),
    pgPolicy('contacts_update_self', {
      for: 'update',
      to: appUser,
      using: sql`${t.user_id} = ${currentUserId}`,
      withCheck: sql`${t.user_id} = ${currentUserId}`,
    }),
    // RLS on location_contacts applies inside: owners see their own links.
    pgPolicy('contacts_select_owner', {
      for: 'select',
      to: appUser,
      using: sql`exists (select 1 from public.location_contacts lc where lc.contact_id = ${t.id} and ${ownsLocation(sql`lc.location_id`)})`,
    }),
    // Owners add a new (unclaimed) contact, then attach it with
    // location_contacts_insert_owner in the same transaction. It isn't
    // visible to them until linked, so the insert can't use RETURNING.
    pgPolicy('contacts_insert_owner', {
      for: 'insert',
      to: appUser,
      withCheck: sql`${t.user_id} is null and exists (select 1 from public.location_owners o where o.user_id = ${currentUserId})`,
    }),
    // Unclaimed, and every linked location is the caller's — editing a shared
    // contact would change other sites' listings. Security definer: under RLS
    // the owner can't see the links that would fail the check.
    pgPolicy('contacts_update_owner', {
      for: 'update',
      to: appUser,
      using: sql`${t.user_id} is null and (select public.owns_all_contact_locations(${t.id}))`,
      withCheck: sql`${t.user_id} is null and (select public.owns_all_contact_locations(${t.id}))`,
    }),
  ],
);

// Editor-managed HTML for fixed page slots (top, footer). Keys are defined in
// code (SECTION_KEYS in lib/sections.ts) and seeded by migration. HTML is
// sanitized on save and again on render.
export const siteSections = pgTable.withRLS(
  'site_sections',
  {
    key: text('key').primaryKey(),
    html: text('html').notNull().default(''),
    ...audit,
  },
  (t) => [
    check('site_sections_key_format', sql`${t.key} ~ '^[a-z][a-z0-9_-]*$'`),
    pgPolicy('site_sections_select_public', {
      for: 'select',
      to: appUser,
      using: sql`true`,
    }),
    ...editorWritePolicies('site_sections'),
    // No delete policy: empty html hides a section.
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
// select only the shared values, in SQL.
export const locationContacts = pgTable.withRLS(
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
    ...editorWritePolicies('location_contacts'),
    editorDeletePolicy('location_contacts'),
    // Owners attach, detach, and set the listing on their own locations
    // (editing the contact itself is contacts_update_owner).
    pgPolicy('location_contacts_select_owner', {
      for: 'select',
      to: appUser,
      using: ownsLocation(t.location_id),
    }),
    pgPolicy('location_contacts_insert_owner', {
      for: 'insert',
      to: appUser,
      withCheck: ownsLocation(t.location_id),
    }),
    pgPolicy('location_contacts_delete_owner', {
      for: 'delete',
      to: appUser,
      using: ownsLocation(t.location_id),
    }),
    // Role, primary flag, and what's shown publicly.
    pgPolicy('location_contacts_update_owner', {
      for: 'update',
      to: appUser,
      using: ownsLocation(t.location_id),
      withCheck: ownsLocation(t.location_id),
    }),
  ],
);
