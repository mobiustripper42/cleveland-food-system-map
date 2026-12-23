'use server';

import { eq } from 'drizzle-orm';
import { refresh, updateTag } from 'next/cache';
import { asUser } from '@/lib/db';
import { canEditLocation, LOCATIONS_TAG } from '@/lib/db/queries';
import { locations, marketSchedules } from '@/lib/db/schema';
import { type HoursInput, parseHours } from '@/lib/hours';
import { getSession } from '@/lib/session';

export type SaveHoursResult =
  { status: 'saved'; message: string } | { status: 'error'; message: string };

/**
 * Replaces a location's hours with `input` ([] clears them). Editors or that
 * location's owners. The location row is locked so two saves can't interleave
 * and leave both sets of rows.
 */
export async function saveHours(
  locationId: string,
  input: HoursInput[],
): Promise<SaveHoursResult> {
  const session = await getSession();
  if (!session) return { status: 'error', message: 'Sign in again.' };
  // The only gate (no RLS).
  if (typeof locationId !== 'string' || !(await canEditLocation(locationId))) {
    return { status: 'error', message: 'Not allowed.' };
  }
  const parsed = parseHours(input);
  if (!parsed.ok) return { status: 'error', message: parsed.message };

  const saved = await asUser(session.user.id, async (tx) => {
    const [row] = await tx
      .select({ id: locations.id })
      .from(locations)
      .where(eq(locations.id, locationId))
      .for('update');
    if (!row) return false;
    await tx
      .delete(marketSchedules)
      .where(eq(marketSchedules.location_id, locationId));
    if (parsed.rows.length) {
      await tx
        .insert(marketSchedules)
        .values(parsed.rows.map((r) => ({ ...r, location_id: locationId })));
    }
    return true;
  });
  if (!saved) return { status: 'error', message: 'Not allowed.' };

  updateTag(LOCATIONS_TAG);
  refresh();
  return {
    status: 'saved',
    message: parsed.rows.length ? 'Saved hours.' : 'Saved. No hours listed.',
  };
}
