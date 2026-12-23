/**
 * scripts/import-kml.ts — KML import tool for Cleveland Food System Map
 *
 * Usage:
 *   npm run import-kml -- [--dry-run] [--verbose] [--file path/to/file.kml]
 *
 * Writes through Drizzle over DATABASE_URL (from .env.local). That connection
 * has full access, so this is trusted tooling only; created_by/updated_by stay null.
 *
 * Idempotent: locations upsert on (name, lat, lng), contacts on email, links
 * on (location, contact) — a re-import overwrites a KML contact's listing
 * (public, role, primary). The whole import runs in one transaction.
 * Placemarks without <coordinates> (the markets) are geocoded from their
 * address via the US Census geocoder — once: later runs reuse the stored pin,
 * so editor corrections stick.
 * Re-imports never touch `status` on existing locations (so editor archiving
 * survives) or `location_files` (uploaded images).
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import * as xml2js from 'xml2js';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import {
  contacts,
  locationContacts,
  locations,
  type contactRole,
  type locationCategory,
} from '../lib/db/schema.ts';
import { formatAddress, parseOneLineAddress } from '../lib/address.ts';
import { linkContactsToVerifiedUsers } from '../lib/db/contacts.ts';
import { normalizePhone } from '../lib/phone.ts';
import { geocodeAddress, outsideCleveland } from '../lib/geocode.ts';
import { wardFor } from '../lib/wards.ts';

// ---------------------------------------------------------------------------
// Env
// ---------------------------------------------------------------------------

const ENV_FILE = path.resolve(import.meta.dirname, '../.env.local');
if (fs.existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);

const DATABASE_URL = process.env.DATABASE_URL ?? '';

// ---------------------------------------------------------------------------
// CLI flags
// ---------------------------------------------------------------------------

const args = process.argv.slice(2);
const DRY_RUN = args.includes('--dry-run');
const VERBOSE = args.includes('--verbose');
const fileArg =
  args.indexOf('--file') !== -1 ? args[args.indexOf('--file') + 1] : undefined;
const KML_FILE =
  fileArg ?? path.resolve(process.cwd(), 'scripts/cleveland-food-map.kml');

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type Category = (typeof locationCategory.enumValues)[number];
type ContactRole = (typeof contactRole.enumValues)[number];

interface ContactRecord {
  name: string | null;
  phone: string | null;
  email: string | null;
  /** From the label ("Garden Manager" → leader); only roles the category offers. */
  role: ContactRole | null;
}

interface LocationRecord {
  name: string;
  category: Category;
  lat: number | null;
  lng: number | null;
  street: string | null;
  city: string | null;
  state: string | null;
  zip: string | null;
  ward: number | null;
  website: string | null;
  /** Rich text (HTML): the location's About section. */
  about: string | null;
}

interface ParsedPlacemark {
  location: LocationRecord;
  contacts: ContactRecord[];
  /** Index into contacts of the primary: the leader, else a lone contact. */
  primary: number | null;
}

// ---------------------------------------------------------------------------
// Category mapping
// ---------------------------------------------------------------------------

const STYLE_MAP: Array<[string, Category]> = [
  ['icon-1582-0F9D58', 'garden'],
  ['icon-1566-A52714', 'farm'],
  ['icon-1578-9C27B0', 'market'],
];

function categoryFromStyleUrl(styleUrl: string | undefined): Category | null {
  if (!styleUrl) return null;
  for (const [substring, category] of STYLE_MAP) {
    if (styleUrl.includes(substring)) return category;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Description parsing
//
// Descriptions are <br>-separated lines, mostly "Label: value". Contact lines
// (manager / email / phone) become contacts and are kept OUT of about. The KML
// was public, so imported contacts are listed publicly (show_* per field
// present); about holds everything unrecognized.
// ---------------------------------------------------------------------------

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const EMAIL_RE_LOOSE = /[^\s@]+@[^\s@]+\.[^\s@]+/;

function stripHtml(html: string): string {
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

type LineKind = 'name' | 'email' | 'phone' | 'website' | 'address' | 'skip';

// Label → field. "Garden Manger" and "Phone Number" are real typos/variants in the source.
function classifyLabel(label: string): LineKind | null {
  const l = label.toLowerCase();
  if (/manag|manger|director|contact/.test(l)) return 'name';
  if (l === 'email') return 'email';
  if (/phone|number/.test(l)) return 'phone';
  if (l === 'website') return 'website';
  if (l === 'farm address') return 'address';
  // Ward is computed from the coordinates; neighborhood is not stored.
  if (l === 'ward' || l === 'neighborhood') return 'skip';
  return null;
}

// Name label → role. Only "Garden Manager" (and the "Garden Manger" typo) maps
// for now; "Farm Manager", "Executive Director", "Contact" have no role option.
function labelRole(label: string): ContactRole | null {
  return /garden\s+mana?ge?r/i.test(label) ? 'leader' : null;
}

/**
 * Plain lines → one escaped paragraph with <br>s: the same shape the
 * location_about migration gave the old notes. Sanitized again on render
 * (lib/rich-text.ts sanitizeContent).
 */
function textToHtml(text: string | null): string | null {
  if (!text) return null;
  const escaped = text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  return `<p>${escaped.split('\n').join('<br>')}</p>`;
}

function parseDescription(html: string) {
  const people: ContactRecord[] = [];
  const about: string[] = [];
  let website: string | null = null;
  let address: string | null = null;

  // A new contact starts at each name line, or when the current contact
  // already has the field being set (e.g. a second "Email:" line).
  const current = (field?: 'phone' | 'email'): ContactRecord => {
    const last = people.at(-1);
    if (last && (!field || last[field] === null)) return last;
    const fresh: ContactRecord = {
      name: null,
      phone: null,
      email: null,
      role: null,
    };
    people.push(fresh);
    return fresh;
  };

  // Split on <br>, and also before an inline "Phone:"/"Email:" that shares a
  // line with the manager name ("Terra Thomas Phone: ...").
  const lines = html.split(/<br\s*\/?>|(?=\b(?:Phone|Email)\s*:)/i);
  for (const raw of lines) {
    const line = stripHtml(raw);
    if (!line) continue;

    const labeled = line.match(/^([A-Za-z /]+?)\s*:\s*(.*)$/);
    const kind = labeled ? classifyLabel(labeled[1]!) : null;
    const value = labeled ? labeled[2]!.trim() : line;

    if (kind === 'name' && EMAIL_RE.test(value)) {
      // "Contact: someone@example.org"
      current('email').email = value.toLowerCase();
    } else if (kind === 'name') {
      people.push({
        name: value || null,
        phone: null,
        email: null,
        role: labelRole(labeled![1]!),
      });
    } else if (kind === 'email') {
      current('email').email = value.toLowerCase() || null;
    } else if (kind === 'phone' || (!kind && /^[\d\s().-]{10,}$/.test(line))) {
      current('phone').phone = normalizePhone(value) ?? value;
    } else if (kind === 'website') {
      website = value || null;
    } else if (kind === 'address') {
      address = value || null;
    } else if (kind !== 'skip') {
      about.push(line);
    }
  }

  return {
    contacts: people.filter((c) => c.name || c.phone || c.email),
    about: about.join('\n') || null,
    website,
    address,
  };
}

// ---------------------------------------------------------------------------
// Address cleanup — strip trailing neighborhood suffix
// e.g. "1234 Main St, Cleveland, OH 44105 Glenville" → "1234 Main St, Cleveland, OH 44105"
// Strategy: if there is a 5-digit ZIP, keep everything up to and including it.
// ---------------------------------------------------------------------------

// Drops the trailing neighborhood: "4274 Pearl Rd, Cleveland, OH 44109 Old
// Brooklyn" → up to the ZIP. Greedy so a 5-digit street number isn't the ZIP.
function cleanAddress(raw: string | null | undefined): string | null {
  if (!raw) return null;
  return (raw.match(/^.*\b\d{5}\b/)?.[0] ?? raw).trim() || null;
}

// ---------------------------------------------------------------------------
// KML parsing
// ---------------------------------------------------------------------------

// xml2js produces deeply nested arrays; these helpers dereference safely.
function first<T>(val: T | T[] | undefined): T | undefined {
  if (Array.isArray(val)) return val[0];
  return val;
}

function attr(node: Record<string, unknown>, name: string): string | undefined {
  const attrs = node['$'] as Record<string, string> | undefined;
  return attrs?.[name];
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type XmlNode = Record<string, any>;

function extendedData(placemark: XmlNode, name: string): string | undefined {
  const extData = first(placemark['ExtendedData']) as XmlNode | undefined;
  const dataNodes: XmlNode[] = Array.isArray(extData?.['Data'])
    ? extData['Data']
    : [];
  const node = dataNodes.find((d) => attr(d, 'name') === name);
  return node ? (first(node['value']) as string | undefined) : undefined;
}

function parsePlacemark(
  placemark: XmlNode,
): { record: ParsedPlacemark; warnings: string[] } | { error: string } {
  const warnings: string[] = [];

  const name = (first(placemark['name']) as string | undefined)?.trim() ?? '';
  const styleUrl = first(placemark['styleUrl']) as string | undefined;
  const rawCoords = first(first(placemark['Point'])?.['coordinates']) as
    string | undefined;
  const rawAddress = first(placemark['address']) as string | undefined;
  const descHtml =
    (first(placemark['description']) as string | undefined) ?? '';

  // --- Coordinates ---
  let lat: number | null = null;
  let lng: number | null = null;
  if (rawCoords) {
    const parts = rawCoords.trim().split(',');
    const parsedLng = parseFloat(parts[0] ?? '');
    const parsedLat = parseFloat(parts[1] ?? '');
    if (!isFinite(parsedLat) || !isFinite(parsedLng)) {
      warnings.push(
        `"${name}": invalid coordinates "${rawCoords}" — will be imported with null lat/lng`,
      );
    } else {
      lat = parsedLat;
      lng = parsedLng;
    }
  }

  // --- Category ---
  const category = categoryFromStyleUrl(styleUrl);
  if (!category)
    return {
      error: `"${name}": unrecognized styleUrl "${styleUrl ?? ''}"`,
    };

  // --- Ward ---
  // From the 2026 boundaries, not the KML's Ward field (old 17-ward map).
  // Recomputed in writeRecords once a missing pin is geocoded.
  const ward = wardFor(lat, lng);

  // --- Description ---
  const desc = parseDescription(descHtml);
  // Roles are garden vocabulary (roleOptions in lib/locations.ts, which plain
  // Node can't import).
  const people =
    category === 'garden'
      ? desc.contacts
      : desc.contacts.map((c) => ({ ...c, role: null }));
  const leaders = people.flatMap((c, i) => (c.role === 'leader' ? [i] : []));
  const primary = leaders[0] ?? (people.length === 1 ? 0 : null);
  const website = extendedData(placemark, 'Website')?.trim() || desc.website;
  const address = cleanAddress(rawAddress ?? desc.address);

  // --- Warnings ---
  if (!rawCoords)
    warnings.push(
      address
        ? `"${name}": missing <coordinates> — will geocode "${address}"`
        : `"${name}": missing <coordinates> and address — will be imported with null lat/lng`,
    );
  if (desc.contacts.length === 0) warnings.push(`"${name}": no contact info`);
  if (leaders.length > 1)
    warnings.push(`"${name}": ${leaders.length} garden managers — first is primary`);
  if (people.length > 1 && primary === null)
    warnings.push(`"${name}": ${people.length} contacts, none primary`);
  for (const c of desc.contacts) {
    if (c.email && !EMAIL_RE.test(c.email))
      warnings.push(`"${name}": malformed email "${c.email}"`);
    if (c.phone && !/^\d{10}( x\d+)?$/.test(c.phone))
      warnings.push(`"${name}": malformed phone "${c.phone}"`);
  }
  if (
    desc.about &&
    (EMAIL_RE_LOOSE.test(desc.about) || normalizePhone(desc.about) !== null)
  )
    warnings.push(
      `"${name}": about text looks like it contains contact info (public!)`,
    );
  if (lat !== null && lng !== null && outsideCleveland(lat, lng))
    warnings.push(
      `"${name}": coordinates (${lat}, ${lng}) outside Cleveland bounding box`,
    );
  else if (lat !== null && lng !== null && ward === null)
    warnings.push(`"${name}": coordinates outside Cleveland's wards`);

  return {
    record: {
      location: {
        name,
        category,
        lat,
        lng,
        ...parseOneLineAddress(address),
        ward,
        website,
        about: textToHtml(desc.about),
      },
      contacts: people,
      primary,
    },
    warnings,
  };
}

// ---------------------------------------------------------------------------
// Database writes
// ---------------------------------------------------------------------------

interface WriteCounts {
  inserted: number;
  updated: number;
  geocoded: number;
  contactsCreated: number;
  contactsClaimed: number;
  linksCreated: number;
  primariesSet: number;
}

type Db = ReturnType<typeof drizzle>;
type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

// Returns the contact id, creating the contact if needed. Email is the dedupe
// key; email-less contacts are matched on (name, phone).
async function upsertContact(
  tx: Tx,
  { name, phone, email }: ContactRecord,
): Promise<{ id: string; created: boolean }> {
  const c = { name, phone, email };
  if (c.email) {
    const [row] = await tx
      .insert(contacts)
      .values(c)
      .onConflictDoUpdate({
        target: contacts.email,
        // A claimed contact (user_id set) is that user's profile: keep theirs.
        set: {
          name: sql`case when ${contacts.user_id} is null then coalesce(excluded.name, ${contacts.name}) else ${contacts.name} end`,
          phone: sql`case when ${contacts.user_id} is null then coalesce(excluded.phone, ${contacts.phone}) else ${contacts.phone} end`,
        },
      })
      .returning({ id: contacts.id, created: sql<boolean>`xmax = 0` });
    return row!;
  }

  const [existing] = await tx
    .select({ id: contacts.id })
    .from(contacts)
    .where(
      and(
        isNull(contacts.email),
        sql`${contacts.name} is not distinct from ${c.name}`,
        sql`${contacts.phone} is not distinct from ${c.phone}`,
      ),
    )
    .limit(1);
  if (existing) return { id: existing.id, created: false };

  const [row] = await tx
    .insert(contacts)
    .values(c)
    .returning({ id: contacts.id });
  return { id: row!.id, created: true };
}

// Fills in coordinates for a placemark that has only an address. Reuses the
// pin already stored under this name (geocoded earlier or moved by an editor)
// so the (name, lat, lng) upsert hits the same row; otherwise geocodes, and
// backfills a row previously imported with null coordinates.
async function resolveCoords(
  tx: Tx,
  location: LocationRecord,
): Promise<{ lat: number; lng: number } | null> {
  const [existing] = await tx
    .select({ id: locations.id, lat: locations.lat, lng: locations.lng })
    .from(locations)
    .where(eq(locations.name, location.name))
    .limit(1);
  if (existing?.lat != null && existing.lng != null)
    return { lat: existing.lat, lng: existing.lng };

  const match = await geocodeAddress(location);
  const coords = match && { lat: match.lat, lng: match.lng };
  if (coords && existing)
    await tx.update(locations).set(coords).where(eq(locations.id, existing.id));
  return coords;
}

async function writeRecords(
  db: Db,
  records: ParsedPlacemark[],
  warnings: string[],
): Promise<WriteCounts> {
  const counts: WriteCounts = {
    inserted: 0,
    updated: 0,
    geocoded: 0,
    contactsCreated: 0,
    linksCreated: 0,
    contactsClaimed: 0,
    primariesSet: 0,
  };

  await db.transaction(async (tx) => {
    for (const { location: parsed, contacts: people, primary } of records) {
      let location = parsed;
      if (location.lat === null && location.street) {
        const coords = await resolveCoords(tx, location).catch(
          (e: Error) => `geocoding failed (${e.message})`,
        );
        if (typeof coords === 'object' && coords) {
          location = {
            ...location,
            ...coords,
            ward: wardFor(coords.lat, coords.lng),
          };
          counts.geocoded++;
        } else {
          warnings.push(
            `"${location.name}": ${coords ?? `no geocoder match for "${formatAddress(location)}"`} — imported with null lat/lng`,
          );
        }
      }

      // status is only set on insert, so re-imports don't republish archived rows.
      const [loc] = await tx
        .insert(locations)
        .values({ ...location, status: 'published' })
        .onConflictDoUpdate({
          target: [locations.name, locations.lat, locations.lng],
          set: {
            category: sql`excluded.category`,
            // Gardens only: kept unless the KML moves it out of `garden`.
            sprout: sql`${locations.sprout} and excluded.category = 'garden'`,
            plots: sql`case when excluded.category = 'garden' then ${locations.plots} end`,
            // The reverse: never on gardens.
            payment_programs: sql`case when excluded.category = 'garden' then '{}'::text[] else ${locations.payment_programs} end`,
            programs_verified_on: sql`case when excluded.category <> 'garden' then ${locations.programs_verified_on} end`,
            street: sql`excluded.street`,
            city: sql`excluded.city`,
            state: sql`excluded.state`,
            zip: sql`excluded.zip`,
            ward: sql`excluded.ward`,
            website: sql`excluded.website`,
            about: sql`excluded.about`,
          },
        })
        .returning({ id: locations.id, inserted: sql<boolean>`xmax = 0` });
      if (loc!.inserted) counts.inserted++;
      else counts.updated++;

      // The KML was public: list what it gave. Re-imports overwrite the
      // listing of KML contacts; contacts editors added are left alone.
      let primaryId: string | null = null;
      for (const [i, person] of people.entries()) {
        const contact = await upsertContact(tx, person);
        if (contact.created) counts.contactsCreated++;
        if (i === primary) primaryId = contact.id;
        const [link] = await tx
          .insert(locationContacts)
          .values({
            location_id: loc!.id,
            contact_id: contact.id,
            role: person.role,
            is_primary: false,
            show_name: person.name !== null,
            show_email: person.email !== null,
            show_phone: person.phone !== null,
          })
          .onConflictDoUpdate({
            target: [locationContacts.location_id, locationContacts.contact_id],
            set: {
              role: sql`excluded.role`,
              is_primary: false,
              show_name: sql`excluded.show_name`,
              show_email: sql`excluded.show_email`,
              show_phone: sql`excluded.show_phone`,
            },
          })
          .returning({ created: sql<boolean>`xmax = 0` });
        if (link!.created) counts.linksCreated++;
      }

      // One primary per location (location_contacts_one_primary_idx): clear
      // any other first, including one an editor picked.
      if (primaryId) {
        await tx
          .update(locationContacts)
          .set({ is_primary: false })
          .where(
            and(
              eq(locationContacts.location_id, loc!.id),
              eq(locationContacts.is_primary, true),
            ),
          );
        await tx
          .update(locationContacts)
          .set({ is_primary: true })
          .where(
            and(
              eq(locationContacts.location_id, loc!.id),
              eq(locationContacts.contact_id, primaryId),
            ),
          );
        counts.primariesSet++;
      }
    }

    // New contacts whose email already belongs to a verified user.
    counts.contactsClaimed = await linkContactsToVerifiedUsers(tx);
  });

  return counts;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main() {
  // --- Read file ---
  if (!fs.existsSync(KML_FILE)) {
    console.error(`File not found: ${KML_FILE}`);
    process.exit(1);
  }
  const kmlText = fs.readFileSync(KML_FILE, 'utf-8');

  // --- Parse XML ---
  const parsed = await xml2js.parseStringPromise(kmlText, {
    explicitArray: true,
  });

  const folders: XmlNode[] = [];
  const doc = parsed?.['kml']?.['Document']?.[0] ?? parsed?.['kml'];
  const topFolders: XmlNode[] = doc?.['Folder'] ?? [];
  // Flatten nested folders
  function collectFolders(nodes: XmlNode[]) {
    for (const f of nodes) {
      folders.push(f);
      if (f['Folder']) collectFolders(f['Folder'] as XmlNode[]);
    }
  }
  collectFolders(topFolders);

  const allPlacemarks: XmlNode[] = folders.flatMap(
    (f) => (f['Placemark'] as XmlNode[] | undefined) ?? [],
  );

  // Also pick up top-level placemarks outside any folder
  const topPlacemarks: XmlNode[] = doc?.['Placemark'] ?? [];
  allPlacemarks.push(...topPlacemarks);

  // --- Parse placemarks ---
  const records: ParsedPlacemark[] = [];
  const allWarnings: string[] = [];
  const allErrors: string[] = [];

  for (const pm of allPlacemarks) {
    const result = parsePlacemark(pm);
    if ('error' in result) {
      allErrors.push(result.error);
    } else {
      records.push(result.record);
      allWarnings.push(...result.warnings);
    }
  }

  // --- Validation: duplicate names within file ---
  const nameCounts = new Map<string, number>();
  for (const r of records) {
    nameCounts.set(r.location.name, (nameCounts.get(r.location.name) ?? 0) + 1);
  }
  for (const [name, count] of nameCounts) {
    if (count > 1)
      allWarnings.push(
        `"${name}": duplicate name appears ${count} times in file`,
      );
  }

  if (VERBOSE) printVerboseTable(records);

  // Records with critical errors are skipped; records with only warnings
  // still proceed.
  let counts: WriteCounts | null = null;
  if (!DRY_RUN) {
    if (!DATABASE_URL) {
      console.error('DATABASE_URL not set in .env.local');
      process.exit(1);
    }
    const client = postgres(DATABASE_URL, { max: 1 });
    try {
      counts = await writeRecords(drizzle({ client }), records, allWarnings);
    } finally {
      await client.end();
    }
  }

  printSummary(
    allPlacemarks.length,
    records,
    counts,
    allErrors.length,
    allWarnings,
    allErrors,
  );
}

function printVerboseTable(records: ParsedPlacemark[]) {
  const COL = {
    name: 40,
    cat: 8,
    lat: 11,
    lng: 12,
    ward: 5,
    contacts: 50,
  };
  const pad = (s: string | number | null, w: number) =>
    String(s ?? '')
      .slice(0, w)
      .padEnd(w);

  const header =
    pad('Name', COL.name) +
    '  ' +
    pad('Cat', COL.cat) +
    '  ' +
    pad('Lat', COL.lat) +
    '  ' +
    pad('Lng', COL.lng) +
    '  ' +
    pad('Ward', COL.ward) +
    '  ' +
    pad('Contacts', COL.contacts);
  const divider = '-'.repeat(header.length);

  console.log('\n' + header);
  console.log(divider);

  for (const { location: r, contacts: people, primary } of records) {
    const contactSummary = people
      .map(
        (c, i) =>
          (i === primary ? '★ ' : '') +
          (c.role ? `[${c.role}] ` : '') +
          [c.name, c.phone, c.email].filter(Boolean).join(' / '),
      )
      .join('; ');
    console.log(
      pad(r.name, COL.name) +
        '  ' +
        pad(r.category, COL.cat) +
        '  ' +
        pad(r.lat?.toFixed(5) ?? 'null', COL.lat) +
        '  ' +
        pad(r.lng?.toFixed(5) ?? 'null', COL.lng) +
        '  ' +
        pad(r.ward, COL.ward) +
        '  ' +
        pad(contactSummary, COL.contacts),
    );
  }
  console.log(divider);
}

function printSummary(
  placemarks: number,
  records: ParsedPlacemark[],
  counts: WriteCounts | null,
  skipped: number,
  warnings: string[],
  errors: string[],
) {
  const contactCount = records.reduce((n, r) => n + r.contacts.length, 0);
  console.log(`\n--- Import Summary${counts ? '' : ' (dry run)'} ---`);
  console.log(`Placemarks found:  ${placemarks}`);
  console.log(`Parsed valid:      ${records.length}`);
  console.log(`Contacts parsed:   ${contactCount}`);
  console.log(`Skipped:           ${skipped}`);
  if (counts) {
    console.log(`Inserted:          ${counts.inserted}`);
    console.log(`Updated:           ${counts.updated}`);
    console.log(`Located:           ${counts.geocoded}`);
    console.log(`Contacts created:  ${counts.contactsCreated}`);
    console.log(`Links created:     ${counts.linksCreated}`);
    console.log(`Primaries set:     ${counts.primariesSet}`);
    console.log(`Contacts claimed:  ${counts.contactsClaimed}`);
  }

  if (warnings.length > 0) {
    console.log(`\nWarnings (${warnings.length}):`);
    for (const w of warnings) console.log(`  ⚠ ${w}`);
  }

  if (errors.length > 0) {
    console.log(`\nErrors (${errors.length}):`);
    for (const e of errors) console.log(`  ✗ ${e}`);
  }

  console.log('');
}

main().catch((err: unknown) => {
  console.error('Fatal:', err);
  process.exit(1);
});
