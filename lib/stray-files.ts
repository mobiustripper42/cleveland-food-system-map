/**
 * Which objects in the file bucket nobody uses. Pure; the daily sweep
 * (app/api/cron/uploads) does the listing and deleting.
 */
export type StoredObject = { key: string; lastModified: number };

/** Far longer than an upload can take, so one in progress is never a stray. */
export const STRAY_AGE_MS = 24 * 60 * 60 * 1000;

export type StrayResult =
  { ok: true; strays: string[] } | { ok: false; reason: string };

/**
 * Objects not in `live` (every key the database references) and older than
 * STRAY_AGE_MS. Refuses when the two don't look like a pair: a bucket and
 * database from different environments would make every file a "stray".
 */
export function findStrays(
  objects: StoredObject[],
  live: string[],
  now = Date.now(),
): StrayResult {
  const stored = new Set(objects.map((o) => o.key));
  const found = live.filter((k) => stored.has(k)).length;
  if (objects.length && (!live.length || found < live.length / 2)) {
    return {
      ok: false,
      reason: `Only ${found} of the database's ${live.length} files are in the bucket. Is this the right bucket and database?`,
    };
  }
  const used = new Set(live);
  return {
    ok: true,
    strays: objects
      .filter((o) => !used.has(o.key) && now - o.lastModified > STRAY_AGE_MS)
      .map((o) => o.key),
  };
}
