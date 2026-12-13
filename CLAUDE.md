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
| Backend  | Postgres (hosted on Supabase) via Drizzle; photos in a public bucket                       |
| Auth     | BetterAuth (Drizzle adapter, in-process) — email code, passkey, password, Google, Facebook |
| Email    | Resend (`resend` SDK in `lib/email.ts`) — sign-in, verification, and reset codes           |
| Hosting  | Vercel                                                                                     |
| DNS      | Namecheap → Cloudflare → Vercel                                                            |

---

## Repo Structure

```
/
├── app/                  # Next.js App Router routes
│   ├── layout.tsx        # Root layout + site metadata; icon.svg = favicon
│   ├── (site)/           # Home `/`: layout.tsx = nav + top/footer site sections; page.tsx (server, Drizzle) → MapClient.tsx ('use client'). `/map` 308s here; `/?location=<id>` opens that panel
│   │   └── locations/    # Public browse: page.tsx (tiles/list, category + name filter, URL state via lib/browse.ts); [id]/ = per-location page (prerendered, metadata, JSON-LD; tabs About · History · Contact, `#tab` deep-links, lib/location-tabs.ts; Contact = public contacts + streamed contact form); [id]/edit/ = edit page (editors + that location's owners), tabbed Details · About · History · Files · People (`?tab=`, lib/editor-tabs.ts; one tab per content section); new/ = editor-only create (button on the list), actions.ts = location server actions (asUser), people-actions.ts = contacts/owners on a location, file-actions.ts = library upload/rename/delete + set profile photo, content-actions.ts = save a content section (About, History)
│   │   └── contact/      # General contact form `/contact` (to editors); actions.ts also serves a location's Contact tab (primary contact, else editors). `/contact?location=<id>` redirects to `/locations/<id>#contact`. Email only, nothing stored
│   ├── sitemap.ts, robots.ts # / + /locations + every published /locations/<id>
│   ├── admin/            # Editors only: index of admin tools; sections/ (site_sections HTML), editors/ (add/remove editors) — server actions via asUser
│   ├── login/            # Sign-in / sign-up page (email code default, passkey, password, Google, Facebook)
│   ├── account/          # Signed-in users: contact info (own `contacts` row), passkeys
│   └── api/auth/[...all]/ # BetterAuth handler (all auth endpoints)
├── components/           # shadcn components + contact-form (+ StreamedContactForm for prerendered pages), login form, auth/logout buttons, nav-links; ui/rich-text-editor (Lexical, reusable — posts HTML in a hidden input; `content` prop = long-form toolbar: text size, rule, images + PDF links from Files), ui/rich-text/file-image-node (Lexical node for a library image)
│   ├── map/              # map-view (Leaflet), location-panel, category-filter, search-bar — client-only, via MapClient
│   └── locations/        # location-details (header shared by map panel + detail page, plus ContentBody/ContactList; no hooks), location-tabs (detail page tabs), location-tile (tile/row), locations-browser, location-fields (inputs shared by create + edit), location-form (create), location-edit-form (edit), location-people (contacts + editors list, per-contact listing editor with live preview), contact-card (public contact block, shared), location-editor-tabs (the edit page's tabs; panels stay mounted), location-content-form (one content section's tab: editor + own Save), location-files (Files tab: upload queue, rename, delete), profile-photo-field + file-picker-dialog (photo = a pick from the library; the picker also serves the content editor, images or PDFs), edit-link (streams per-request edit access)
├── hooks/                # use-is-desktop (SSR-safe)
├── lib/
│   ├── types.ts          # Shared TypeScript types (derived from Drizzle schema/queries)
│   ├── geo.ts            # LatLng/UserPosition, haversine distanceMiles, formatMiles
│   ├── db/               # Drizzle: schema.ts, auth-schema.ts (BetterAuth tables), index.ts (server-only client), queries.ts, users.ts, contacts.ts (contact ↔ user linking)
│   ├── sections.ts       # SECTION_KEYS for site_sections (server-only)
│   ├── rich-text.ts      # sanitize-html allowlists per use (`section`, `location`), sanitizeContent/contentPlainText for content sections, extractLinks (server-only)
│   ├── content-sections.ts # location content sections (`about`, `history`): labels, help, text sizes, max length (client + server)
│   ├── locations.ts      # CATEGORIES, category labels/colors, status labels + parseLocationForm (shared client/server validation)
│   ├── format.ts         # schedule/time/phone formatters, directionsUrl
│   ├── browse.ts         # /locations URL state: parseBrowseParams, browseQuery, matchesName
│   ├── site-url.ts       # SITE_URL (absolute origin from Vercel env) — metadataBase, sitemap, robots
│   ├── address.ts        # street/city/state/zip helpers: formatAddress, parseOneLineAddress (client/server/scripts)
│   ├── phone.ts          # normalizePhone — storage format for contact phones (client/server/scripts)
│   ├── geocode.ts        # US Census geocoder (free, no key) + Cleveland bbox check — form lookup + import-kml
│   ├── wards.ts          # wardAt/wardFor — council ward from lat/lng (point-in-polygon over wards-data.ts, generated, 2026 15-ward map; server/scripts only)
│   ├── files.ts          # location file kinds, accepted types, size limits, names, R2 key prefix (client + server)
│   ├── upload-client.ts  # browser upload: scale images, XHR PUT with progress, startUpload/finishUpload
│   ├── r2.ts             # Cloudflare R2 (aws4fetch, server-only): presigned PUT, HEAD, list, delete, prefix sweep
│   ├── auth.ts           # BetterAuth server config (server-only)
│   ├── auth-client.ts    # BetterAuth React client, for 'use client' code
│   ├── session.ts        # getSession() — the one way server code reads the session
│   ├── email.ts          # Resend sender (one-time codes, contact form)
│   ├── contact.ts        # CONTACT_LIMITS, contactHref (client + server)
│   ├── contact-token.ts  # contact-form timing token (HMAC on BETTER_AUTH_SECRET; <3s or >24h = bot); getContactFormProps() = token + session defaults, per request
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
| `locations`                                             | Public site data. `status` enum `draft \| published \| archived` (default `draft`). Address split into `street/city/state/zip`. `social_links`, `about`, `history` = rich text (sanitized HTML) |
| `market_schedules`                                      | Weekday + open/close time + optional season dates, per location                                                                     |
| `contacts`                                              | Manager name/phone/email — PII. Optional `user_id` (unique) = that user's profile; see Auth → Contacts ↔ users                   |
| `location_contacts`                                     | locations ↔ contacts (many-to-many) + the listing: `is_primary` (one per location, shown on the map), `role` (garden roles; null elsewhere), `public_name`, `show_name/email/phone` (all off by default) |
| `location_files`                                        | A location's file library in R2: `kind` (`image \| document`), `name` (friendly, 1–100, the only updatable column), `path`/`thumb_path` = R2 keys. Editors + owners insert/rename/delete. `locations.profile_file_id` points at one (composite FK, same location, SET NULL on delete) |
| `location_owners`                                       | locations ↔ BetterAuth `user` — non-editors who may edit that location's content (not status). Managed on `/locations/<id>/edit` (People) |
| `site_sections`                                         | Editor HTML per page slot (`key` PK: `top`, `footer`). Public read; sanitized on save and render. No delete — empty hides           |
| `editors`                                               | Allowlist of BetterAuth `user` ids — managed at `/admin/editors` or `npm run add-editor -- <email>`                                 |
| `user`, `session`, `account`, `verification`, `passkey` | BetterAuth tables (`lib/db/auth-schema.ts`, camelCase TS keys). Server only — never reach a page or the client |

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
  `status` (the app drops it; `locations_status_editor_only` trigger rejects it too). They edit a contact's details only if
  it's unclaimed and every location it's on is theirs (`ownsAllContactLocations` in queries.ts, `mayEdit` in people-actions)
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
- KML import script lives in `scripts/import-kml.ts` — upserts on name + lat + lng; one-line KML addresses split via `parseOneLineAddress`
- Rich text (`site_sections.html`, `locations.social_links`, `locations.about`, `locations.history`) is sanitized
  on save and again on render via `lib/rich-text.ts`; render it in a `.rich-text` element (`app/globals.css`).
  The `location` profile tags each link with a platform icon class from its host (`link-icon-facebook|instagram|web`,
  glyphs as CSS masks in `globals.css`) — add platforms in `LINK_ICONS` + `PLATFORM_NAMES`. On render, `shortenLinkText` shows a bare-URL link as just its page name `social_links` uses `RichTextEditor` (Lexical); `/admin/sections` is still a raw-HTML textarea (to move to it)
- Address is stored split (`street`, `city`, `state`, `zip`); public queries join it into one `address` string with `formatAddress`
- Ward is derived, never typed: `wardFor(lat, lng)` (`lib/wards.ts`) on every create/update and in import-kml; null without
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
  picked file ≤ `FILE_MAX_UPLOAD_MB`, stored ≤2 MB), PDFs go as-is (≤ `FILE_MAX_UPLOAD_MB`). `startUpload` presigns PUTs, the browser PUTs to R2 (XHR for progress), then
  `finishUpload` HEAD-checks the objects and inserts the row. `sweepLibrary` (file-actions.ts) clears abandoned uploads
  older than 15 min, keeping every key the DB references — never call `sweepPrefix` on a library prefix without that
  `keep` list. Never delete a `location_files` row without deleting its objects
- Public contacts: a contact is private unless its `location_contacts.show_*` flags say otherwise. `selectLocations`
  (`lib/db/queries.ts`) picks only the shared values in SQL — never select contact ids or unshared fields for the public.
  Roles/labels live in `lib/locations.ts` (`roleOptions`, `contactLabel`, `contactRank`). People actions and
  `/account` saves `updateTag(LOCATIONS_TAG)` since contacts now feed the public map
- Read data via Drizzle on the server (`lib/db`), not supabase-js. `DATABASE_URL` has full access —
  public queries must filter `status = 'published'` and select no PII/audit columns themselves;
  contact queries must check editor membership (`getEditorContacts()`)
- User-initiated writes go through `asUser(session.user.id, tx => …)` (`lib/db/index.ts`): sets `app.user_id`
  so the audit trigger records `*_by` and the guard triggers apply. It does not authorize — check first.
  After writes that change the public map, `updateTag(LOCATIONS_TAG)`
- Contact form (`components/contact-form.tsx`, action in `app/(site)/contact/`; per location on its page's Contact tab): mails the location's primary contact (`getContactRecipient`, private email
  included — mailer only, never rendered), else every verified editor (`getEditorEmails`). Sender is Reply-To. Spam:
  honeypot `website` field + timing token; trapped submits get a fake "sent"
- Unauthenticated access: `proxy.ts` is default-deny; public routes are allowlisted there

---

## Workflow Rules

- All feature work on `dev` branch
- PR to `main` — even solo
- Every PR gets code review agent comment before merge
- Reference issue numbers in commits: `fixes #12`
- Pull before every session — non-negotiable
- CLAUDE.md gets updated at the start of each new phase

---

## Completed Phases

### Phase 0 — Pre-Development

- [x] dev-decisions.md committed to repo
- [x] CLAUDE.md committed to repo
- [x] GitHub Project board created
- [x] All issues created via setup script
- [x] Supabase project created
- [x] Vercel project created, linked to repo

### Phase 1 — Scaffold

- [x] Vite + React + TypeScript scaffold initialized
- [x] react-leaflet, react-router-dom, @supabase/supabase-js installed
- [x] .env.example committed
- [x] Repo structure in place per CLAUDE.md

### Phase 2 — Data & Infrastructure

- [x] `locations` table created with schema above
- [x] Unique constraint on `(name, lat, lng)`
- [x] `lat` and `lng` are nullable — markets missing coordinates imported with null
- [x] RLS policies in place (anon select archived=false, authenticated select all, authenticated write)
- [x] Storage bucket `location-images` created — 5MB limit, jpeg/png/webp only
- [x] KML import script at `scripts/import-kml.ts` — run with `npm run import-kml`
- [x] 105 records imported from KML

### Phase 3 — Public Map UI

- [x] `src/lib/supabase.ts` — typed Supabase client
- [x] `src/lib/types.ts` — shared TypeScript types from DB schema
- [x] `src/pages/MapPage.tsx` — public map with react-leaflet
- [x] Category-colored pins (green/red/purple per design rules)
- [x] Click-to-open location detail panel (mobile sheet, desktop sidebar overlay)
- [x] Filter by category with counts
- [x] Client-side text search (name + notes, debounced 200ms)
- [x] Locations with null lat/lng excluded from map, no error thrown
- [x] Accessibility pass — ARIA labels, keyboard nav, focus management, WCAG AA contrast
- [x] Mobile zoom buttons fixed (custom `<button>` control, no `<a href="#">`)
- [x] Mobile keyboard/viewport fix (`100dvh`)
- [ ] Custom pin icons — #50 (deferred, needs design reference)
- [ ] Collapsible search/filter strip — #45 (deferred)
- [ ] Desktop sidebar pushes map — #48 (deferred)

---

## Current Phase

**Vite → Next.js migration (in progress, branch `getabetterpic/map-in-nextjs`)**

- [x] Next.js + Supabase starter scaffolded (`create-next-app`), Prettier added
- [x] Public map ported to `app/map/page.tsx` (`MapView` loaded with `ssr: false`)
- [x] `leaflet`, `react-leaflet`, `@types/leaflet` re-added
- [x] `src/lib/supabase.ts` switched to `@supabase/ssr` + `NEXT_PUBLIC_*` env vars
- [x] `useIsDesktop` made SSR-safe (defaults to mobile, resolves after mount)
- [x] Vite leftovers removed (entry files, configs, template CSS/assets, `src/pages-src/`)
- [x] `import-kml` restored on the Drizzle schema — `npm run import-kml` (Node runs the .ts directly; needs `DATABASE_URL`)
- [x] Map is the home page `/` (`app/(site)/`); `/map` → `/` (308 in `next.config.ts`)
- [x] `site_sections` table + `/admin/sections` editor — top and footer HTML above/below the map
- [x] Starter leftovers removed (Supabase OG image, next-themes/dark mode, unused shadcn components); metadataBase → production URL
- [x] Replace starter auth with BetterAuth (folds into #26/#27)
- [x] Map reads via Drizzle in a server component; `src/lib/supabase.ts` + `useLocations` removed
- [x] `/map` layout with nav + auth button; `/map` public in proxy allowlist
- [x] `src/` folded into `components/map/`, `hooks/`, `lib/`
- [ ] Update Vercel project framework preset + env vars

**Phase 4 — Admin UI** (paused until migration lands)

- [x] Auth flow — email code (default), passkey, password, Google, Facebook (#26) — BetterAuth
- [x] Protected route — redirect unauthenticated to /login (#27)
- [x] Location list view (#28) — made public at `/locations` (+ `/locations/[id]`, sitemap); admin can reuse its components with a status filter
- [x] Add location form (#29) — `/locations/new`, editor-only "New location" button on `/locations` (old `/admin/locations/new` 308s)
- [x] Edit location form (#30) — `/locations/[id]/edit`, Edit links on list tiles/rows + map panel; People section = contacts + owners (one row per person, joined on `contacts.user_id`)
- [x] Archive / restore location (#31) — status filter on `/locations` for editors/owners (`getManagedLocations`, via `getEditAccess`); status changes in the edit form
- [x] Image upload (#32) — profile image on Cloudflare R2 (`location_files`, browser-scaled, presigned PUT)
- [ ] R2 custom domain (e.g. files.clevelandfoodsystem.land) instead of the r2.dev URL — env change only
- [ ] Form validation — client and Supabase (#33) — UX half done in the UX audit PR: field errors with icon +
  `aria-invalid`/`aria-describedby`, focus first invalid field, input kept on error, unsaved-changes guard
- [ ] Mobile-first admin layout (#34)

---

## Agent Notes

### Code Review Agent

Runs on every PR via GitHub Actions. Posts review as a PR comment.
Workflow file: `.github/workflows/code-review.yml`
Focus: TypeScript correctness, security (no exposed keys), missing `isEditor`/`canEditLocation` checks before writes, mobile layout issues.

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
