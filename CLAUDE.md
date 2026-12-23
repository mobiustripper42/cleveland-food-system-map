# CLAUDE.md — Cleveland Food System Map

This file is the persistent context for Claude Code sessions on this project.
Read it at the start of every session. Do not skip it.

---

## What This Project Is

A community food resource web app for a Cleveland nonprofit, replacing a Google My Maps
implementation. Public-facing map of community gardens, urban farms, and farmers markets.
Lightweight admin UI for 2–5 authorized editors.

**Domain:** clevelandfoodsystem.land
**Repo:** cleveland-food-system-map

---

## Stack

| Layer    | Tool                                                                                       |
| -------- | ------------------------------------------------------------------------------------------ |
| Frontend | Next.js 16 (App Router, Turbopack) + React 19 + TypeScript                                 |
| Styling  | Tailwind + shadcn/ui (from starter); existing map components use inline styles             |
| Map      | react-leaflet + OpenStreetMap (client-only via `next/dynamic`, `ssr: false`)               |
| Backend  | Postgres (dev Supabase, prod SiteGround) via Drizzle; photos in a public R2 bucket         |
| Auth     | BetterAuth (Drizzle adapter, in-process) — email code, passkey, password, Google, Facebook |
| Email    | Resend (`resend` SDK in `lib/email.ts`) — sign-in, verification, and reset codes           |
| Hosting  | SiteGround                                                                                     |
| DNS      | Namecheap                                                       |

---

## Repo Structure

```
/
├── app/                  # Next.js App Router routes
│   ├── layout.tsx        # Root layout + site metadata; icon.svg = favicon
│   ├── (site)/           # Home `/`: layout.tsx = nav + top/footer site sections; page.tsx (server, Drizzle) → MapClient.tsx ('use client'). `/map` 308s here; `/?location=<id>` opens that panel
│   │   └── locations/    # Public browse: page.tsx (tiles/list, category + name filter, URL state via lib/browse.ts); [id]/ = per-location page (prerendered, metadata, JSON-LD; tabs About · History · Events · Contact, `#tab` deep-links, lib/location-tabs.ts; Contact = public contacts + streamed contact form); [id]/edit/ = edit page (editors + that location's owners), tabbed Details · Hours · About · History · Events · Files · People (`?tab=`, lib/editor-tabs.ts; one tab per content section); new/ = editor-only create (button on the list), actions.ts = location server actions (asUser), people-actions.ts = contacts/owners on a location, file-actions.ts = library upload/rename/delete + set profile photo, content-actions.ts = save a content section (About, History), hours-actions.ts = replace a location's hours
│   │   └── events/       # Public `/events` (upcoming + in-progress, grouped by month, JSON-LD Event); actions.ts = save/cancel/delete an event (location or site-wide)
│   │   └── contact/      # General contact form `/contact` (to editors); actions.ts also serves a location's Contact tab (primary contact, else editors). `/contact?location=<id>` redirects to `/locations/<id>#contact`. Email only, no message stored
│   ├── sitemap.ts, robots.ts # / + /locations + every published /locations/<id>
│   ├── admin/            # Editors only: index of admin tools; sections/ (site_sections HTML), editors/ (add/remove editors), events/ (citywide events) — server actions via asUser
│   ├── login/            # Sign-in / sign-up page (email code default, passkey, password, Google, Facebook)
│   ├── account/          # Signed-in users: contact info (own `contacts` row), passkeys
│   ├── api/auth/[...all]/ # BetterAuth handler (all auth endpoints)
│   ├── api/cron/eventbrite/ # Eventbrite import for every linked published location (GET, `Authorization: Bearer $CRON_SECRET`; SiteGround cron every 6h)
│   └── api/cron/uploads/ # Deletes unfinished uploads across the bucket (same secret; SiteGround cron daily; `?dry-run=1` lists them)
├── components/           # shadcn components + contact-form (+ StreamedContactForm for prerendered pages), login form, auth/logout buttons, nav-links; ui/rich-text-editor (Lexical, reusable — posts HTML in a hidden input; `content` prop = long-form toolbar: text size, rule, images + PDF links from Files), ui/rich-text/file-image-node (Lexical node for a library image), ui/calendar + ui/date-picker + ui/popover (react-day-picker month grid, no weekend tint; never native date/datetime inputs — Chrome's popup tints weekends red)
│   ├── map/              # map-view (Leaflet), location-panel, category-filter, search-bar, advanced-filter (Filters button + panel: benefits, Sprout, plots, ward; map + list), open-today ("Open today" toggle + the "N have no hours listed" note), ward-outline (boundary of the filtered ward + zoom to fit) — client-only, via MapClient
│   ├── events/           # event-item (one event + LocationEventList; no hooks), event-manager (editor list: add/edit/cancel/delete, inline form), event-form, event-when-fields (date picker + 15-min start/end selects, multi-day toggle; posts starts_at/ends_at Cleveland time)
│   └── locations/        # location-details (header shared by map panel + detail page, plus ContentBody/ContactList; no hooks), location-tabs (detail page tabs), location-tile (tile/row), locations-browser, location-fields (inputs shared by create + edit, in bordered sections Basics · Photo (edit only, saves on its own) · Location · Online), program-fields (benefits + last confirmed, in Basics), program-badges, location-form (create), location-edit-form (edit), location-people (People tab: people-table; person-dialog = Add a contact / Edit buttons + their dialogs; person-form = the one add/edit form, details first, with live preview), private-contacts (non-public contact info on the detail page, editors + owners), contact-card (public contact block, shared), location-editor-tabs (the edit page's tabs; panels stay mounted), location-content-form (one content section's tab: editor + own Save), location-hours-form (Hours tab: one row per weekday/season, one Save), open-status ("Open now · until 1 PM", computed in the browser), location-files (Files tab: upload queue, rename, delete), profile-photo-field + file-picker-dialog (photo = a pick from the library; the picker also serves the content editor, images or PDFs), edit-link (streams per-request edit access)
├── hooks/                # use-is-desktop (SSR-safe), use-cleveland-now (day + time in Cleveland; null until hydrated)
├── lib/
│   ├── types.ts          # Shared TypeScript types (derived from Drizzle schema/queries)
│   ├── geo.ts            # LatLng/UserPosition, haversine distanceMiles, formatMiles
│   ├── db/               # Drizzle: schema.ts, auth-schema.ts (BetterAuth tables), index.ts (server-only client), queries.ts, users.ts, contacts.ts (contact ↔ user linking)
│   ├── sections.ts       # SECTION_KEYS for site_sections (server-only)
│   ├── rich-text.ts      # sanitize-html allowlists per use (`section`, `location`), sanitizeContent/contentPlainText for content sections, extractLinks (server-only)
│   ├── section-link.ts   # sectionLinkAttribs — target/rel rule for links in site sections (pure, tested)
│   ├── eventbrite.ts     # Eventbrite import (server-only): syncLocation, syncableLocationIds, describeSync
│   ├── events.ts         # EVENT_LIMITS, parseEventForm, parseEventbriteOrganizer, Cleveland-time datetime-local ⇄ ISO (localInputToIso, isoToLocalInput, clevelandDay) (client + server)
│   ├── content-sections.ts # location content sections (`about`, `history`): labels, help, text sizes, max length (client + server)
│   ├── locations.ts      # CATEGORIES, category labels/colors, status labels + parseLocationForm (shared client/server validation)
│   ├── hours.ts          # hoursStatus, isOpenToday, parseHours (shared client/server validation), hoursJsonLd — pure; tested by hours.test.ts (`npm test`)
│   ├── time-options.ts   # 15-minute choices for time selects
│   ├── format.ts         # schedule/time/phone formatters, directionsUrl
│   ├── browse.ts         # /locations URL state (`?category&status&q&view&open=1&sprout=1&ward=N&plots=yes|waitlist&accepts=snap`): parseBrowseParams, browseQuery, matchesQuery, matchesAdvanced (one rule for map + list)
│   ├── site-url.ts       # SITE_URL (absolute origin: Vercel env, else `BETTER_AUTH_URL`; needed at build time) — metadataBase, sitemap, robots
│   ├── address.ts        # street/city/state/zip helpers: formatAddress, parseOneLineAddress (client/server/scripts)
│   ├── phone.ts          # normalizePhone — storage format for contact phones (client/server/scripts)
│   ├── geocode.ts        # US Census geocoder (free, no key) + Cleveland bbox check — form lookup + import-kml
│   ├── wards.ts          # wardAt/wardFor — council ward from lat/lng (point-in-polygon over wards-data.ts, generated, 2026 15-ward map; server/scripts only — the client loads wards-data only by dynamic import, in map/ward-outline)
│   ├── files.ts          # location file kinds, accepted types, size limits, names, R2 key prefix (client + server)
│   ├── cron.ts           # isCronRequest — the secret check for /api/cron/*
│   ├── stray-files.ts    # findStrays — which bucket objects the daily sweep may delete (pure, tested)
│   ├── upload-client.ts  # browser upload: scale images, XHR PUT with progress, startUpload/finishUpload
│   ├── r2.ts             # Cloudflare R2 (aws4fetch, server-only): presigned PUT, HEAD, list, delete, prefix sweep
│   ├── auth.ts           # BetterAuth server config (server-only)
│   ├── auth-client.ts    # BetterAuth React client, for 'use client' code
│   ├── session.ts        # getSession() — the one way server code reads the session
│   ├── email.ts          # Resend sender (one-time codes, contact form)
│   ├── contact-listing.ts # exposed/newlyExposed — which of a contact's own details a listing makes public (pure, client + server; tested)
│   ├── contact.ts        # CONTACT_LIMITS, contactHref (client + server)
│   ├── contact-token.ts  # contact-form timing token (HMAC on BETTER_AUTH_SECRET; <3s or >24h = bot); getContactFormProps() = token + session defaults, per request
│   ├── send-limits.ts    # limits on emails sent: takeContactSlot (5/hour per IP, 20/day per recipient), takeCodeSlot (10/hour per address; server-only)
│   ├── client-ip.ts      # clientIp — rightmost public X-Forwarded-For address, IPv6 as /64 (tested)
│   ├── json-ld.ts        # jsonLdHtml — the only safe way to inline JSON in a <script>
│   └── utils.ts
├── proxy.ts              # Next 16 proxy (formerly middleware) — default-deny, optimistic session-cookie check
├── scripts/
│   ├── import-kml.ts     # KML import tool — permanent, not throwaway
│   ├── add-editor.ts     # Grant editor access by email
│   ├── fetch-wards.ts    # Regenerate lib/wards-data.ts from the city's ArcGIS ward layer (after redistricting)
│   ├── backfill-wards.ts # Recompute every location's ward (npm run backfill-wards[:prod] [-- --dry-run])
│   └── mark-baseline.ts  # Record drizzle/*_baseline as applied on a pre-baseline DB (npm run db:mark-baseline)
├── CLAUDE.md
├── dev-decisions.md
└── .env.example
```

Import alias: `@/*` → repo root (e.g. `@/components/map/map-view`, `@/lib/auth-client`).
`lib/db/schema.ts` imports with `.ts` extensions so `scripts/` can run it under plain Node.

---

## Database Schema

Source of truth: `lib/db/schema.ts` (Drizzle). Migrations in `drizzle/` — `npm run db:generate`,
`npm run db:migrate`. `*_baseline` = the whole schema as of Dec 2026: generated tables + hand-written functions,
triggers, profile FK, section seed. Later changes are normal migrations (custom SQL: `drizzle-kit generate --custom`).
Pre-baseline history sits in `drizzle-archive/` (Supabase-only, never run).

| Table                                                   | Purpose                                                                                                                             |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `locations`                                             | Public site data. `status` enum `draft \| published \| archived` (default `draft`). Address split into `street/city/state/zip`. `established` = partial ISO date text (`1998` / `1998-05` / `1998-05-04`; `isEstablishedDate`, `formatEstablished`), shown only on the detail page. `sprout` = in the Sprout program: gardens only (check), editor-only (`locations_sprout_editor_only` trigger), shown as `SproutBadge`. `plots` = `plot_availability` enum `yes | no | waitlist`, null = not specified: gardens only (check), editors + owners, shown as `PlotsBadge` wherever `SproutBadge` is. `payment_programs` = benefits accepted, `text[]` of `paymentPrograms` keys (schema.ts; checked), never gardens, editors + owners, with `programs_verified_on` (required with any, null without); shown as `ProgramBadges`. `social_links`, `about`, `history` = rich text (sanitized HTML). `events_url` = any external events calendar (shown on the Events tab); `eventbrite_organizer_id` derived from it on save (Eventbrite organizer pages only) |
| `location_event_syncs`                                  | Last Eventbrite import per location: `synced_at`, `error` (null = OK). No audit columns, so syncs don't touch `locations.updated_*`. Editors + owners see it on the edit page |
| `market_schedules`                                      | Weekday + open/close time + optional season dates, per location (any category). Editors + owners, Hours tab; a save replaces all rows                                                                     |
| `contacts`                                              | Manager name/phone/email — PII. Optional `user_id` (unique) = that user's profile; see Auth → Contacts ↔ users                   |
| `location_contacts`                                     | locations ↔ contacts (many-to-many) + the listing: `is_primary` (one per location; what it shares, name included, shows on the map), `role` (garden roles; null elsewhere), `public_name`, `show_name/email/phone` (all off by default) |
| `location_files`                                        | A location's file library in R2: `kind` (`image \| document`), `name` (friendly, 1–100, the only updatable column), `path`/`thumb_path` = R2 keys. Editors + owners insert/rename/delete. `locations.profile_file_id` points at one (composite FK, same location, SET NULL on delete) |
| `location_owners`                                       | locations ↔ BetterAuth `user` — non-editors who may edit that location's content (not status). Managed on `/locations/<id>/edit` (People) |
| `events`                                                | One-off events: `title`, `description` (rich text, stored like `about`), `starts_at`/`ends_at` (timestamptz, end ≥ start), `cancelled` (stays listed, flagged). `location_id` null = site-wide (editor-only, `events_site_editor_only` trigger). Public once saved if the location is published; hard deletes OK. `source` (`manual \| eventbrite`) + `external_id` (unique together) + `external_url`: imported rows are a read-only mirror; `hidden` (imported only) keeps one off public pages |
| `site_sections`                                         | Editor HTML per page slot (`key` PK: `top`, `footer`). Public read; sanitized on save and render. No delete — empty hides           |
| `contact_limits`                                        | Email-sending counters (contact form, sign-in codes): `key` (HMAC of IP or address, never the value), `count`, `expires_at`. No audit columns; expired rows are deleted on the next message |
| `editors`                                               | Allowlist of BetterAuth `user` ids — managed at `/admin/editors` or `npm run add-editor -- <email>`                                 |
| `user`, `session`, `account`, `verification`, `passkey`, `rate_limit` | BetterAuth tables (`lib/db/auth-schema.ts`, camelCase TS keys). Server only — never reach a page or the client |

- Primary keys are KSUIDs from `public.gen_ksuid()` (DB default)
- `created_at/by`, `updated_at/by` are set by the `set_audit_fields` trigger; client values are ignored
- Snake_case TS keys on app tables (types derive from them in `lib/types.ts`)
- `*_by` and `editors.user_id` are `text` FKs to `user.id`. Supabase-era users were migrated with ids kept

Authorization (app-enforced — no RLS, no DB roles; SiteGround can't `CREATE ROLE`):

- `DATABASE_URL` has full access. **Every write must be preceded by an app check**: `isEditor()` or
  `canEditLocation(id)` (`lib/db/queries.ts`; `access()` in people-actions, `authorize()` in file-actions). There is
  no database backstop — a missing check is an open write
- Public: `locations` where `status = 'published'` + their schedules/files/shared contacts (queries filter themselves)
- Editors (row in `editors`): everything; add/remove editors, but not themselves (so the last editor stays)
- Owners (row in `location_owners`): read + edit their own locations' content, files, contact links and listings — not
  `status` or `sprout` (the app drops them; the `locations_status_editor_only` / `locations_sprout_editor_only` triggers
  reject them too — an owner may only clear `sprout` by moving the location out of `garden`). They edit a contact's details only if
  it's unclaimed and every location it's on is theirs (`ownsAllContactLocations` in queries.ts, `mayEdit` in people-actions).
  They may newly show a contact's real name/email/phone only if they may edit it or it's their own (`ownerMayPublish`; a "Show as"
  name is always fine), and link by email only their own contact or an unclaimed one already on a location of theirs. An email
  belonging to another contact or verified account gets one neutral refusal (`EMAIL_REFUSED`) — never say which
- Events: editors + that location's owners add/edit/cancel/delete a location's events (`authorize()` in events/actions.ts;
  writes re-check the event's `location_id`). Site-wide events (`location_id` null) are editors only
- Signed-in users: their own contact (`where user_id = them`) on `/account`
- Nobody deletes `locations` — archive instead. Signed in ≠ editor: OAuth lets anyone create a user
- Triggers key on `public.current_user_id()` (the `app.user_id` that `asUser()` sets): `set_audit_fields` records `*_by`;
  `locations_status_editor_only` and `contacts_link_guard` (no setting `user_id` / changing a claimed email) apply only
  inside `asUser`. Contact linking (`lib/db/contacts.ts`) therefore runs on plain `db`
- New database (any Postgres 15+, no extensions or extra roles): `npm run db:migrate`. A database built before the
  baseline: `npm run db:mark-baseline` once, then `db:migrate` (`*_converge_pre_baseline` drops its policies and RLS).
  Moving data: `pg_dump --data-only --schema=public` → `pg_restore --data-only --disable-triggers` (keeps
  `*_by`/timestamps; the baseline already seeds `site_sections` top/footer, so skip or truncate those rows)
- Databases: dev = Supabase (`.env.local`), prod = SiteGround (`.env.prod.local`, just its `DATABASE_URL`; your IP
  must be allowlisted in SiteGround for remote Postgres). Nothing migrates prod automatically — per release:
  `npm run db:migrate` (dev) → `npm run db:migrate:prod` → merge. Additive changes go before the deploy; drops/renames
  the live code still uses go after it (or split across two releases). Never migrate in the Vercel build — previews would hit prod

---

## Environment Variables

Never commit secrets. All env vars in Vercel dashboard and `.env.local` locally.

See `.env.example`: `DATABASE_URL`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `GOOGLE_CLIENT_ID/SECRET`,
`FACEBOOK_CLIENT_ID/SECRET`, `RESEND_API_KEY`, `EMAIL_FROM`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`,
`R2_BUCKET`, `R2_PUBLIC_BASE_URL`, and optional file limits `LOCATION_MAX_FILES` (10), `LOCATION_MAX_STORAGE_MB` (250),
`FILE_MAX_UPLOAD_MB` (10) — read server-side in `lib/file-limits.ts`, passed to the edit UI as props.
`EVENTBRITE_TOKEN` (a private token from any Eventbrite account) and `CRON_SECRET` (16+ chars, gates `/api/cron/*` via `lib/cron.ts`).
No `NEXT_PUBLIC_*` vars — nothing client-side needs config.

`.env.local` and `.env.prod.local` (prod `DATABASE_URL`, for `db:migrate:prod` only) are gitignored. `.env.example` is committed with empty values.

---

## Design Rules

- **Mobile first.** Every component starts at 320px and scales up.
- **Breakpoint:** 768px for desktop layout (sidebar + map).
- **Colors:** white/grey/black base. `#3a7d44` accent used sparingly.
- **Links:** blue `#1d4ed8` + underline — use the `.link` class (`app/globals.css`, token `--link`); never inline the hex.
- **No red** anywhere, pins included — colorblind accessibility. `--destructive` is near-black.
- **Destructive actions** use dark/black styling (`variant="destructive"`) behind a confirm: `ConfirmButton` /
  `ConfirmDialog` (`components/ui/confirm-button.tsx`, shadcn AlertDialog). Never native `confirm()`.
- **Never color alone:** categories carry a glyph (`components/locations/category-icon.tsx`) + label; errors and
  successes carry an icon (`FieldError` / `FormStatus` in `components/ui/field-error.tsx`).
- **Touch targets ≥44px:** `Button`/`Input` default to `h-11`; standalone links get `inline-flex min-h-11 items-center`.
  Inputs are 16px on mobile (iOS zooms on smaller). Never remove a focus ring without a replacement.
- **Colors live in tokens** (`app/globals.css` + `tailwind.config.ts`: `link`, `brand`, `muted-foreground`, …),
  not raw hex in components. Category colors are the exception: `CATEGORY_COLORS` / `CATEGORY_ON_COLORS` in `lib/locations.ts`.
- **Typography:** clean, no decorative fonts in UI.
- Less is more. No over-polished AI aesthetic.

### Pin colors

| Category                    | Color            | Glyph (lucide)   | Text on fill |
| --------------------------- | ---------------- | ---------------- | ------------ |
| Community Garden            | `#3a7d44` green  | `Leaf`           | white        |
| Urban Farm                  | `#d97706` amber  | `Tractor`        | dark         |
| Farmers Market / Farm Stand | `#7b2d8b` purple | `ShoppingBasket` | white        |

Amber replaced red (`#c0392b`): it differs from the green in lightness, so the two stay apart under
protan/deutan simulation. White text on amber fails contrast — use `CATEGORY_ON_COLORS`.

---

## Auth

- BetterAuth (`lib/auth.ts`). Sign-up is open; being signed in grants nothing without an `editors` row
- Methods: emailed 6-digit code (default, also creates accounts), passkey (added from `/account`,
  rpID = `BETTER_AUTH_URL` hostname), email + password, Google, Facebook
- Every emailed thing is a code via the `emailOTP` plugin, sent with Resend (`lib/email.ts`; `EMAIL_FROM`
  must be on a Resend-verified domain): sign-in, password-account verification
  (`requireEmailVerification`), password reset. No links
- Rate limits: BetterAuth's, in `rate_limit` (production builds only): 10 per 15 min per IP and path for codes and passwords.
  No visitor IP → one shared count, 20× looser. Codes are also capped at 10/hour per address, in dev too: a `before` hook over `CODE_PATHS` —
  add any new endpoint that emails a code there
- Account linking: Google only (verified emails). Unverified local accounts never get linked, and a code
  sign-in on one revokes its unproven password — blocks pre-registration takeover. Don't loosen
  `requireLocalEmailVerified` or trust Facebook
- Contacts ↔ users (`lib/db/contacts.ts`): linking is lazy and proof-based — a contact is claimed when a user with a
  *verified* matching email exists (BetterAuth `databaseHooks` on user create/update, KML import, `/account` save).
  Contacts never create users. Claimed email mirrors `user.email`. Users edit name/phone on `/account`
- Server: `getSession()` from `lib/session.ts`. Client: `authClient` from `lib/auth-client.ts`
- Protected routes redirect unauthenticated users to `/login`. The proxy cookie check is optimistic —
  always verify with `getSession()` in the page/action
- Editor management: `/admin/editors` (by email; creates a verified user if missing, via `lib/db/users.ts`)
  or `npm run add-editor -- <email>`. No invite email is sent
- Never roll custom auth logic

---

## Data Rules

- `status = 'published'` is the public filter — never hard delete; archive with `status = 'archived'`
- KML import script lives in `scripts/import-kml.ts` — upserts on name + lat + lng; one-line KML addresses split via `parseOneLineAddress`.
  The KML was public, so imported contacts are listed publicly (`show_*` on for each field present); "Garden Manager" →
  role `leader` (gardens only; no other label maps yet); the leader, else a lone contact, is primary. Re-imports
  overwrite KML contacts' listings and replace the location's primary when the KML names one (`npm run import-kml[:prod]`)
- Rich text (`site_sections.html`, `locations.social_links`, `locations.about`, `locations.history`) is sanitized
  on save and again on render via `lib/rich-text.ts`; render it in a `.rich-text` element (`app/globals.css`).
  The `location` profile tags each link with a platform icon class from its host (`link-icon-facebook|instagram|web`,
  glyphs as CSS masks in `globals.css`) — add platforms in `LINK_ICONS` + `PLATFORM_NAMES`. On render, `shortenLinkText` shows a bare-URL link as just its page name `social_links` uses `RichTextEditor` (Lexical); `/admin/sections` is still a raw-HTML textarea (to move to it)
- Address is stored split (`street`, `city`, `state`, `zip`); public queries join it into one `address` string with `formatAddress`
- Ward is public (detail page shows "Cleveland Ward N"; map + list filter by it) but derived, never typed: `wardFor(lat, lng)` (`lib/wards.ts`) on every create/update and in import-kml; null without
  coordinates or outside the city. The KML's own Ward values are the old 17-ward map and are ignored. After a redistricting:
  `node scripts/fetch-wards.ts`, then `npm run backfill-wards` and `backfill-wards:prod`
- Geocoding: `lib/geocode.ts` (Census, US only, misses bare place names). Admin form looks it up on demand and on save when coordinates are blank — editor-gated so we're not an open geocoding proxy
- Files live in Cloudflare R2 bucket `food-system-map`, one library per location (`location_files`): images and PDFs,
  each with a friendly `name`. Content links to a file by id — so far only `locations.profile_file_id` (the hero image);
  future links follow that pattern and use `FilePickerDialog`. Deleting a file clears the profile pointer (FK)
- Content sections (`lib/content-sections.ts`, one `locations` column + one edit tab each; `about` replaced `notes`):
  files are referenced by id — `<img data-file-id class="img-align-* img-size-* [img-wrap]">` (set in the editor's Image options dialog; `img-wrap` floats it so text flows beside) and `<a data-file-id class="file-link">`.
  `sanitizeContent(html, files, 'store')` on save keeps only ids from that location's library (the editor's PDF links
  arrive as plain links to the file URL and are recognized by it); `'render'` fills `src`/`href` from the library for the
  page and the editor. A deleted file just drops out. Public lists carry only `about_text` (plain, for search and
  meta description); the detail page renders the HTML via `getLocationContent`. Not shown in the map panel
- R2 keys: `locations/<location_id>/files/<uuid>.<ext>` (images also `<uuid>-thumb.<ext>`; pre-library photos keep
  `…/profile/…`). Server-generated, never reused, cached immutable. Public URL = `R2_PUBLIC_BASE_URL` + key, built
  server-side (`publicFileUrl`, `toEditorFile` in `lib/db/queries.ts`). The bucket is public: anyone with a link can open a file
- Limits per location (env, `lib/file-limits.ts`): file count, total stored bytes (thumbs not counted), and max picked
  file size. `startUpload` checks early; `finishUpload` checks again with the location row locked (`FOR UPDATE`) so
  concurrent uploads can't overshoot. App-enforced only — a trigger can't read env
- Uploads (`lib/upload-client.ts`): images are scaled in the browser (≤1600px + ≤480px thumb, WebP else JPEG; the
  picked file ≤ `FILE_MAX_UPLOAD_MB`, stored ≤2 MB), PDFs go as-is (≤ `FILE_MAX_UPLOAD_MB`). `startUpload` presigns PUTs for the exact declared size (R2 refuses any other), the browser PUTs to R2 (XHR for progress), then
  `finishUpload` HEAD-checks the objects and inserts the row. `sweepLibrary` (file-actions.ts) clears abandoned uploads
  older than 15 min, keeping every key the DB references — never call `sweepPrefix` on a library prefix without that
  `keep` list. The daily cron does the same for the whole bucket after 24h (`lib/stray-files.ts`), and stops if the bucket and
  database don't match. Never delete a `location_files` row without deleting its objects
- Events (`lib/events.ts`): times are instants shown and entered in Cleveland time (`America/New_York`, explicit everywhere —
  never the server's or viewer's zone). Descriptions follow the content-section file rules (`contentLibrary` + `sanitizeContent`;
  site-wide events have no library). Public queries (`getUpcomingEvents`, `getLocationEvents`) cache hourly under `EVENTS_TAG` +
  `LOCATIONS_TAG`, so an ended event can linger up to an hour; event writes `updateTag(EVENTS_TAG)`. A file used in an event
  description shows as "Event: <title>" in the Files tab
- Benefits: names and wording live only in `PAYMENT_PROGRAMS` (`lib/locations.ts`). State no match amounts or caps (they
  change). Produce Perks requires SNAP. A new program = key in schema.ts + its check (migration) + an entry there + an icon
- Hours (`lib/hours.ts`): no rows = unknown, never "closed" — markets and farms say "Hours not listed", gardens nothing.
  "Open today" keeps only places listed as open now or later today and says how many have no hours. Status is computed in
  the browser (`useClevelandNow`): pages are prerendered, so never compute it on the server. Seasons are full dates and
  expire ("Listed season ended …") until someone enters the next year's
- Eventbrite import (`lib/eventbrite.ts`): a location whose `events_url` is an Eventbrite organizer page
  (`eventbrite.*/o/<slug>-<id>`) gets that organizer's upcoming public events as `source = 'eventbrite'` rows. One site
  token reads any organizer's *upcoming* events (`/organizers/<id>/events/?status=live`); past ones never come back, so
  ended rows stay as history. An upcoming row missing from the list is looked up by id: cancelled → flagged, unlisted/draft/404
  → deleted. Only the summary is stored (the full description stays on Eventbrite, linked). Runs on plain `db` (system
  write, `*_by` null) on link save, "Sync now" (edit page Events tab), and the cron route; callers authorize. Event actions
  refuse edit/cancel/delete on imported rows (`sameEvent`); only `setEventHidden`. Two locations on one organizer: the
  first keeps the rows. Not on page load — pages are prerendered and cached
- Public contacts: a contact is private unless its `location_contacts.show_*` flags say otherwise. `selectLocations`
  (`lib/db/queries.ts`) picks only the shared values in SQL — never select contact ids or unshared fields for the public.
  Roles/labels live in `lib/locations.ts` (`roleOptions`, `contactLabel`, `contactRank`). People actions and
  `/account` saves `updateTag(LOCATIONS_TAG)` since contacts now feed the public map
- Read data via Drizzle on the server (`lib/db`), not supabase-js. `DATABASE_URL` has full access —
  public queries must filter `status = 'published'` and select no PII/audit columns themselves;
  private contact queries must check `canEditLocation(id)` (`getPrivateContacts(id)`: only what the public page doesn't show, for editors + owners)
- User-initiated writes go through `asUser(session.user.id, tx => …)` (`lib/db/index.ts`): sets `app.user_id`
  so the audit trigger records `*_by` and the guard triggers apply. It does not authorize — check first.
  After writes that change the public map, `updateTag(LOCATIONS_TAG)`
- Contact form (`components/contact-form.tsx`, action in `app/(site)/contact/`; per location on its page's Contact tab): mails the location's primary contact (`getContactRecipient`, private email
  included — mailer only, never rendered), else every verified editor (`getEditorEmails`). Sender is Reply-To. Spam:
  honeypot `website` field + timing token; trapped submits get a fake "sent".
  Rate limits (`lib/send-limits.ts`) count only valid messages, and over the limit the sender is told — don't make it silent
- Unauthenticated access: `proxy.ts` is default-deny; public routes are allowlisted there

---

## Security

- Inline JSON in a `<script>` (JSON-LD) goes through `jsonLdHtml` (`lib/json-ld.ts`), never raw `JSON.stringify`.
  Owners write `name`/About, so a raw `</script>` there is stored XSS that runs as any editor who views the page
- HTTP headers: in `next.config.ts` for every path, fixed at build time (needs the `R2_*` vars then).
  Enforced: no framing, `base-uri`, `object-src`, nosniff, HSTS, referrer and permissions policies. The full CSP is report-only
  (browser console; no collector) — a new outside origin must be added to it. No nonces: they don't work with prerendered pages,
  so the CSP doesn't stop injected inline script.
  Never import project files into `next.config.ts`: SiteGround's build can't load them (`lib/next-config.test.ts` checks)

Open items from the Dec 2026 review:

- [x] Owners can read/publish any contact's PII by email (`attachContact` links claimed contacts; owners can set `show_*`) (#86)
- [x] Rate-limit the contact form (token replayable 24h, no per-IP/recipient limit) (#87)
- [x] HTTP security headers in `next.config.ts` (frame-ancestors, nosniff, HSTS, Referrer/Permissions-Policy, report-only CSP) (#88)
- [x] Persistent BetterAuth rate limiting (`storage: 'database'`, stricter OTP send / sign-in rules) (#89)
- [x] Bound presigned upload size + global stray sweep (#90)
- [x] Hygiene: pin `next`; `section` profile keeps arbitrary `<a target>` (#91)

---

## Workflow Rules

- All feature work on `dev` branch
- PR to `main` — even solo
- Every PR gets a code review before merge (no automated reviewer right now — the GitHub Actions one was removed; a replacement is planned)
- Reference issue numbers in commits: `fixes #12`
- Pull before every session — non-negotiable
- CLAUDE.md gets updated at the start of each new phase

---

## Completed Phases


## Current Phase

**Phase 4 — Admin UI** (paused until migration lands)

- [ ] R2 custom domain (e.g. files.clevelandfoodsystem.land) instead of the r2.dev URL — env change only
  `aria-invalid`/`aria-describedby`, focus first invalid field, input kept on error, unsaved-changes guard

---

## Agent Notes

### KML Import Validation Agent

Runs as part of `scripts/import-kml.ts` before any upsert.
Reports: duplicate names, missing coordinates, malformed email/phone, unknown categories.
Critical errors (unrecognized category) skip that record. Warnings (missing coords, no contact, outside bounding box or the city's wards) are logged but never block the import.

---

## Prompt Tips for This Project

- Always specify file paths explicitly
- Name exact fields, types, and behavior expected
- Auth touches at least two layers — always say so in the prompt
- Form changes touch UI + validation + Supabase call — specify all three
- Mobile layout first, then desktop — never the other way
- Anything touching `window`/`document`/Leaflet needs `'use client'` and, at import time,
  `next/dynamic` with `ssr: false` — say which in the prompt
- `cacheComponents` keeps left routes alive in a hidden `<Activity>`: effects tear down on navigate-away
  and re-run on return, state and DOM persist. Imperative libs (Leaflet) must survive that — see
  `useFreshInstance` in `components/map/map-view.tsx`
- Build prerenders every `/locations/[id]`: the DB pool drops to 1 connection per worker in the build phase
  (`lib/db/index.ts`) so the session pooler's 15-client cap holds. Don't raise it
- Server vs browser auth matters: `getSession()` (`lib/session.ts`) in server components/actions,
  `authClient` (`lib/auth-client.ts`) in `'use client'` code

## Communication Style

- Prompts are the deliverable — keep them tight and copyable
- No disclaimers, no beginner warnings
- Flag uncertainty explicitly rather than guessing
- Answer within scope of what was asked
- Be terse. One or two sentences unless the answer genuinely requires more.
  No preamble, no summary at the end. Sarcasm appreciated

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
