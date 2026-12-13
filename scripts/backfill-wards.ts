/**
 * scripts/backfill-wards.ts — recompute every location's ward from its
 * coordinates (lib/wards.ts). The app does this on each save; run this after
 * regenerating lib/wards-data.ts, or once for rows saved before it did.
 *
 * Usage:
 *   npm run backfill-wards [-- --dry-run]        # .env.local (dev)
 *   npm run backfill-wards:prod [-- --dry-run]   # .env.prod.local
 *
 * Writes over DATABASE_URL with full access (trusted tooling): only rows
 * whose ward changes, outside asUser, so updated_by is left null.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { locations } from '../lib/db/schema.ts';
import { wardFor } from '../lib/wards.ts';

// Doesn't override a DATABASE_URL already set by --env-file (the prod script).
const ENV_FILE = path.resolve(import.meta.dirname, '../.env.local');
if (fs.existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);

const dryRun = process.argv.includes('--dry-run');
if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL not set');
  process.exit(1);
}

const client = postgres(process.env.DATABASE_URL, { max: 1 });
try {
  const db = drizzle({ client });
  const rows = await db
    .select({
      id: locations.id,
      name: locations.name,
      lat: locations.lat,
      lng: locations.lng,
      ward: locations.ward,
    })
    .from(locations)
    .orderBy(locations.name);

  let changed = 0;
  let outside = 0;
  for (const row of rows) {
    const ward = wardFor(row.lat, row.lng);
    if (ward === null && row.lat != null) outside++;
    if (ward === row.ward) continue;
    changed++;
    console.log(`${row.name}: ${row.ward ?? '—'} → ${ward ?? '—'}`);
    if (!dryRun)
      await db.update(locations).set({ ward }).where(eq(locations.id, row.id));
  }
  console.log(
    `${rows.length} locations, ${changed} ${dryRun ? 'would change' : 'changed'}, ${outside} pinned outside the city's wards`,
  );
} finally {
  await client.end();
}
