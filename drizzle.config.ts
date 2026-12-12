import * as fs from 'node:fs';
import { defineConfig } from 'drizzle-kit';

// drizzle-kit doesn't read .env.local itself; a DATABASE_URL already in the
// environment (CI, a one-off override) wins.
if (!process.env.DATABASE_URL && fs.existsSync('.env.local')) {
  process.loadEnvFile('.env.local');
}

export default defineConfig({
  dialect: 'postgresql',
  schema: './lib/db/schema.ts',
  out: './drizzle',
  // Only diff public (hosts like Supabase add their own schemas). Roles
  // (app_user) are created in the baseline migration, not managed by Drizzle.
  schemaFilter: ['public'],
  dbCredentials: { url: process.env.DATABASE_URL! },
});
