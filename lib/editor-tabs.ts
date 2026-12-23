import { CONTENT_SECTIONS } from './content-sections';

/** Tabs of /locations/[id]/edit, in order. `?tab=<name>`; details is the default. */
export const EDITOR_TABS = [
  'details',
  'hours',
  ...CONTENT_SECTIONS,
  'events',
  'files',
  'people',
] as const;
export type EditorTab = (typeof EDITOR_TABS)[number];

export function parseEditorTab(v: unknown): EditorTab {
  return EDITOR_TABS.find((t) => t === v) ?? 'details';
}
