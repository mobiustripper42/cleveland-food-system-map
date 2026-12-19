import { useEffect, useMemo, useState, type RefObject } from 'react';
import { latLngBounds, type LatLngTuple } from 'leaflet';
import { Polygon, useMap } from 'react-leaflet';
import { prefersReducedMotion } from '@/lib/reduced-motion';
import type { WardShape } from '@/lib/wards-data';

const ATTRIBUTION =
  'Ward boundaries: City of Cleveland (<a href="https://opendatacommons.org/licenses/odbl/1-0/">ODbL</a>)';

/** Fit padding, and the smallest map side (px) worth fitting a ward into. */
const PADDING = 24;
const MIN_SIDE = 120;

/** Flat [lng, lat, …] → Leaflet's [lat, lng] pairs. */
function toLatLngs(ring: number[]): LatLngTuple[] {
  const points: LatLngTuple[] = [];
  for (let i = 0; i < ring.length; i += 2)
    points.push([ring[i + 1]!, ring[i]!]);
  return points;
}

/**
 * Boundary of the ward being filtered by, and zooms the map to fit it. The
 * shapes (~30 KB gzipped) load the first time a ward is picked.
 */
export default function WardOutline({
  ward,
  fittedWardRef,
}: {
  ward: number | null;
  /**
   * The ward the map was last fitted to. Owned by the parent, outside the
   * keyed MapContainer, so a remount keeps the user's pan/zoom.
   */
  fittedWardRef: RefObject<number | null>;
}) {
  const map = useMap();
  const [shapes, setShapes] = useState<WardShape[] | null>(null);

  useEffect(() => {
    if (ward === null || shapes) return;
    let stale = false;
    import('@/lib/wards-data').then(
      ({ WARDS }) => {
        if (!stale) setShapes(WARDS);
      },
      // No outline, but the filter still works; the next pick retries.
      (err) => console.error('Could not load ward boundaries', err),
    );
    return () => {
      stale = true;
    };
  }, [ward, shapes]);

  const rings = useMemo(
    () => shapes?.find((s) => s.ward === ward)?.rings.map(toLatLngs) ?? null,
    [shapes, ward],
  );

  useEffect(() => {
    if (ward === null) {
      fittedWardRef.current = null;
      return;
    }
    if (!rings || fittedWardRef.current === ward) return;
    // Picking a ward can itself resize the map (the filter panel rewraps).
    map.invalidateSize({ animate: false, pan: false });
    // On a small phone the open filter panel leaves almost no map: wait until
    // there's room (the panel closes) rather than fit to a sliver.
    const fit = () => {
      const { x, y } = map.getSize();
      if (Math.min(x, y) < MIN_SIDE) return;
      map.off('resize', fit);
      fittedWardRef.current = ward;
      map.fitBounds(latLngBounds(rings.flat()), {
        padding: [PADDING, PADDING],
        animate: !prefersReducedMotion(),
      });
    };
    map.on('resize', fit);
    fit();
    return () => {
      map.off('resize', fit);
    };
  }, [map, ward, rings, fittedWardRef]);

  if (!rings) return null;
  return (
    <>
      {/* White casing, so the line reads over dark or busy tiles. */}
      <Polygon
        positions={rings}
        interactive={false}
        pathOptions={{ color: '#fff', weight: 6, fill: false }}
      />
      <Polygon
        positions={rings}
        interactive={false}
        attribution={ATTRIBUTION}
        pathOptions={{ color: '#171717', weight: 3, fill: false }}
      />
    </>
  );
}
