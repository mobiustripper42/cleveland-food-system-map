import { timingSafeEqual } from 'node:crypto';
import { revalidateTag } from 'next/cache';
import { EVENTS_TAG } from '@/lib/db/queries';
import { syncableLocationIds, syncLocation } from '@/lib/eventbrite';

/**
 * Scheduled Eventbrite import (SiteGround cron, every 6h):
 *   curl -fsS -H "Authorization: Bearer $CRON_SECRET" https://<site>/api/cron/eventbrite
 * Syncs every published location with an Eventbrite organizer, one at a
 * time (gentle on the rate limit), then expires the event pages' cache.
 * Public in proxy.ts; the secret is the only gate.
 */
function authorized(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 16) return false;
  const given = Buffer.from(request.headers.get('authorization') ?? '');
  const want = Buffer.from(`Bearer ${secret}`);
  return given.length === want.length && timingSafeEqual(given, want);
}

export async function GET(request: Request) {
  if (!authorized(request)) {
    return Response.json({ error: 'unauthorized' }, { status: 401 });
  }
  const ids = await syncableLocationIds();
  const failed: { id: string; error: string }[] = [];
  let added = 0;
  let updated = 0;
  let removed = 0;
  for (const id of ids) {
    // One location's failure (even a DB error) mustn't stop the rest.
    const r = await syncLocation(id).catch((err: unknown) => {
      console.error('Eventbrite sync failed', id, err);
      return { ok: false as const, error: 'Unexpected error; see the logs.' };
    });
    if (!r.ok) {
      failed.push({ id, error: r.error });
      continue;
    }
    added += r.added;
    updated += r.updated;
    removed += r.removed;
  }
  if (added || updated || removed) revalidateTag(EVENTS_TAG, 'max');
  return Response.json(
    { locations: ids.length, added, updated, removed, failed },
    // Some locations failed: let the cron's curl -f notice.
    { status: failed.length ? 502 : 200 },
  );
}
