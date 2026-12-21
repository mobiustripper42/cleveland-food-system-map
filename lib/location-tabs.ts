import { CONTENT_SECTIONS } from './content-sections';

/** Tabs of /locations/[id], in order. `#<name>` deep-links; the first shown is the default. */
export const LOCATION_TABS = [
  ...CONTENT_SECTIONS,
  'events',
  'contact',
] as const;
export type LocationTab = (typeof LOCATION_TABS)[number];

export function parseLocationTab(v: unknown): LocationTab | null {
  return LOCATION_TABS.find((t) => t === v) ?? null;
}
