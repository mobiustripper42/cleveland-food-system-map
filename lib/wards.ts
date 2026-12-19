/**
 * Cleveland council ward for a point, from the bundled 2026 boundaries
 * (lib/wards-data.ts). Server and scripts only: no `server-only` (Node
 * scripts import it) and no `@/` imports, but keep it out of client code —
 * the data is ~130 KB. The map's ward outline (components/map/ward-outline.tsx)
 * loads wards-data itself, only via dynamic import.
 */
import { WARDS } from './wards-data.ts';

type Box = { minX: number; minY: number; maxX: number; maxY: number };

const SHAPES = WARDS.map(({ ward, rings }) => {
  const box: Box = {
    minX: Infinity,
    minY: Infinity,
    maxX: -Infinity,
    maxY: -Infinity,
  };
  for (const r of rings) {
    for (let i = 0; i < r.length; i += 2) {
      box.minX = Math.min(box.minX, r[i]!);
      box.maxX = Math.max(box.maxX, r[i]!);
      box.minY = Math.min(box.minY, r[i + 1]!);
      box.maxY = Math.max(box.maxY, r[i + 1]!);
    }
  }
  return { ward, rings, box };
});

/** Even-odd ray cast over all rings, so holes and multipolygons work. */
function inside(x: number, y: number, rings: number[][]): boolean {
  let hit = false;
  for (const r of rings) {
    const n = r.length;
    for (let i = 0, j = n - 2; i < n; j = i, i += 2) {
      const xi = r[i]!,
        yi = r[i + 1]!,
        xj = r[j]!,
        yj = r[j + 1]!;
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
        hit = !hit;
      }
    }
  }
  return hit;
}

/** The ward containing (lat, lng), or null outside the city. */
export function wardAt(lat: number, lng: number): number | null {
  for (const { ward, rings, box } of SHAPES) {
    if (lng < box.minX || lng > box.maxX || lat < box.minY || lat > box.maxY)
      continue;
    if (inside(lng, lat, rings)) return ward;
  }
  return null;
}

/** Ward for optional coordinates; null when either is missing. */
export function wardFor(lat?: number | null, lng?: number | null) {
  return lat == null || lng == null ? null : wardAt(lat, lng);
}
