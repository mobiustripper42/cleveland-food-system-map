import 'server-only';
import { sanitizeRichText } from '@/lib/rich-text';

/** Page slots backed by site_sections rows (seeded by migration). */
export const SECTION_KEYS = ['top', 'footer'] as const;
export type SectionKey = (typeof SECTION_KEYS)[number];

export const SECTION_LABELS: Record<SectionKey, string> = {
  top: 'Top of page',
  footer: 'Footer',
};

export const SECTION_MAX_LENGTH = 20_000;

export function isSectionKey(key: unknown): key is SectionKey {
  return SECTION_KEYS.includes(key as SectionKey);
}

export function sanitizeSectionHtml(html: string): string {
  return sanitizeRichText(html, 'section');
}
