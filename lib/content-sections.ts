/**
 * A location's long-form rich-text sections, each a `locations` column and an
 * editor tab (`/locations/<id>/edit?tab=<section>`). Add History here, as a
 * column in lib/db/schema.ts, and in CONTENT_COLUMNS (content-actions.ts).
 * Client + server.
 */
export const CONTENT_SECTIONS = ['about'] as const;
export type ContentSection = (typeof CONTENT_SECTIONS)[number];

export const CONTENT_SECTION_LABELS: Record<ContentSection, string> = {
  about: 'About',
};

export const CONTENT_SECTION_HELP: Record<ContentSection, string> = {
  about:
    'Tell visitors about this place: what grows here, who it serves, how to get involved. Shown on the location’s page.',
};

/** Text sizes the editor offers (px). 16 is the default, stored as no size. */
export const CONTENT_FONT_SIZES = [14, 16, 20, 24, 30] as const;
export const DEFAULT_FONT_SIZE = 16;
export const FONT_SIZE_LABELS: Record<
  (typeof CONTENT_FONT_SIZES)[number],
  string
> = {
  14: 'Small',
  16: 'Normal',
  20: 'Large',
  24: 'Larger',
  30: 'Largest',
};

/** Raw editor HTML (Lexical markup is wordy); sanitizing shrinks it. */
export const CONTENT_MAX_HTML = 100_000;

export function isContentSection(v: unknown): v is ContentSection {
  return CONTENT_SECTIONS.some((s) => s === v);
}
