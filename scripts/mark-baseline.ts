/**
 * scripts/mark-baseline.ts — record the baseline migration as applied on a
 * database that already has the schema (built by the pre-baseline migrations
 * in drizzle-archive/), so `npm run db:migrate` skips it.
 *
 * Usage:
 *   npm run db:mark-baseline
 *   npm run db:migrate        # then runs only what came after the baseline
 *
 * Fresh databases don't need this: `npm run db:migrate` builds them from the
 * baseline. Refuses unless the last archived migration is recorded, so it
 * can't mark a database that's missing schema. Safe to re-run.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import postgres from 'postgres';

const ENV_FILE = path.resolve(import.meta.dirname, '../.env.local');
if (fs.existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);

// The newest migration the baseline replaces (see drizzle-archive/).
const LAST_ARCHIVED = '20261204173200_location_history';

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL not set in .env.local');
  process.exit(1);
}

const migrationsFolder = path.resolve(import.meta.dirname, '../drizzle');
const baseline = readMigrationFiles({ migrationsFolder }).find((m) =>
  m.name?.endsWith('_baseline'),
);
if (!baseline?.name) {
  console.error(`No *_baseline migration in ${migrationsFolder}`);
  process.exit(1);
}

const sql = postgres(process.env.DATABASE_URL, { max: 1 });
try {
  const [table] = await sql`
    select to_regclass('drizzle.__drizzle_migrations') is not null as exists`;
  const applied = table.exists
    ? await sql<{ name: string | null }[]>`
        select name from drizzle.__drizzle_migrations`
    : [];
  const names = new Set(applied.map((r) => r.name));

  if (names.has(baseline.name)) {
    console.log(`${baseline.name} already recorded — nothing to do.`);
  } else if (!names.has(LAST_ARCHIVED)) {
    console.error(
      `${LAST_ARCHIVED} isn't recorded, so this database doesn't have the ` +
        'full pre-baseline schema. For a fresh database run `npm run db:migrate` instead.',
    );
    process.exitCode = 1;
  } else {
    await sql`
      insert into drizzle.__drizzle_migrations (hash, created_at, name)
      values (${baseline.hash}, ${baseline.folderMillis}, ${baseline.name})`;
    console.log(`Recorded ${baseline.name}. Now run \`npm run db:migrate\`.`);
  }
} finally {
  await sql.end();
}
