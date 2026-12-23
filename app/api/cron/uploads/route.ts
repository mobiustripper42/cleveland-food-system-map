import { isCronRequest } from '@/lib/cron';
import { db } from '@/lib/db';
import { locationFiles } from '@/lib/db/schema';
import { deleteObjects, listObjects } from '@/lib/r2';
import { findStrays } from '@/lib/stray-files';

/**
 * Deletes uploads nobody finished, across the whole bucket (SiteGround cron,
 * daily):
 *   curl -fsS -H "Authorization: Bearer $CRON_SECRET" https://<site>/api/cron/uploads
 * `?dry-run=1` only lists them. Saving or deleting a file also sweeps that
 * location (file-actions.ts); this catches the ones never touched again.
 */
export async function GET(request: Request) {
  if (!isCronRequest(request)) {
    return Response.json({ error: 'unauthorized' }, { status: 401 });
  }
  const dryRun = new URL(request.url).searchParams.get('dry-run') === '1';
  try {
    // Bucket first, database second: a file saved in between counts as used.
    const objects = await listObjects('locations/');
    const rows = await db
      .select({ path: locationFiles.path, thumb: locationFiles.thumb_path })
      .from(locationFiles);
    const live = rows.flatMap((r) => (r.thumb ? [r.path, r.thumb] : [r.path]));

    const result = findStrays(objects, live);
    if (!result.ok) {
      console.error('Upload sweep stopped:', result.reason);
      return Response.json({ error: result.reason }, { status: 409 });
    }
    const { strays } = result;
    if (!dryRun) {
      for (let i = 0; i < strays.length; i += 20) {
        await deleteObjects(strays.slice(i, i + 20));
      }
    }
    return Response.json({
      checked: objects.length,
      ...(dryRun ? { wouldDelete: strays } : { deleted: strays.length }),
    });
  } catch (err) {
    console.error('Upload sweep failed', err);
    return Response.json(
      { error: 'Sweep failed; see the logs.' },
      { status: 502 },
    );
  }
}
