'use server';

import { eq } from 'drizzle-orm';
import { refresh, updateTag } from 'next/cache';
import { asUser, type Tx } from '@/lib/db';
import { pgCode } from '@/lib/db/errors';
import { canEditLocation, LOCATIONS_TAG } from '@/lib/db/queries';
import { locationFiles, locations } from '@/lib/db/schema';
import {
  CONTENT_MAX_HTML,
  CONTENT_SECTION_LABELS,
  type ContentSection,
  isContentSection,
} from '@/lib/content-sections';
import { publicFileUrl } from '@/lib/r2';
import { sanitizeContent } from '@/lib/rich-text';
import { getSession } from '@/lib/session';

export type SaveContentState =
  | { status: 'idle' }
  | { status: 'saved'; message: string }
  | { status: 'error'; message: string };

/** Section → its `locations` column. */
const CONTENT_COLUMNS = {
  about: 'about',
  history: 'history',
} as const satisfies Record<
  ContentSection,
  keyof typeof locations.$inferInsert
>;

export type ContentPreview =
  | { status: 'ok'; stored: string; rendered: string }
  | { status: 'error'; message: string };

/**
 * Unsaved editor HTML as it would be stored and as the page would show it —
 * the same sanitizeContent passes as save and render. Read-only, but gated
 * like a save (the library's URLs aren't for everyone's input).
 */
export async function previewLocationContent(
  locationId: string,
  raw: string,
): Promise<ContentPreview> {
  const session = await getSession();
  if (!session) return { status: 'error', message: 'Sign in again.' };
  if (typeof locationId !== 'string' || !(await canEditLocation(locationId))) {
    return { status: 'error', message: 'Not allowed.' };
  }
  if (typeof raw !== 'string' || raw.length > CONTENT_MAX_HTML) {
    return { status: 'error', message: 'Too long to preview.' };
  }
  const files = (
    await asUser(session.user.id, (tx) => libraryFiles(tx, locationId))
  ).map(({ path, ...f }) => ({ ...f, url: publicFileUrl(path) }));
  const stored = sanitizeContent(raw, files, 'store') ?? '';
  return {
    status: 'ok',
    stored,
    rendered: sanitizeContent(stored, files, 'render') ?? '',
  };
}

/** The location's library, as sanitizeContent needs it (RLS decides). */
function libraryFiles(tx: Tx, locationId: string) {
  return tx
    .select({
      id: locationFiles.id,
      kind: locationFiles.kind,
      name: locationFiles.name,
      path: locationFiles.path,
      width: locationFiles.width,
      height: locationFiles.height,
    })
    .from(locationFiles)
    .where(eq(locationFiles.location_id, locationId));
}

/**
 * Saves one content section. File references are checked against this
 * location's library inside the transaction; stored HTML keeps only their ids
 * (sanitizeContent 'store').
 */
export async function saveLocationContent(
  locationId: string,
  section: ContentSection,
  _prev: SaveContentState,
  formData: FormData,
): Promise<SaveContentState> {
  const session = await getSession();
  if (!session) return { status: 'error', message: 'Sign in again.' };
  if (
    typeof locationId !== 'string' ||
    !isContentSection(section) ||
    !(await canEditLocation(locationId))
  ) {
    return { status: 'error', message: 'Not allowed.' };
  }
  const raw = formData.get('html');
  if (typeof raw !== 'string') {
    return { status: 'error', message: 'Nothing to save.' };
  }
  if (raw.length > CONTENT_MAX_HTML) {
    return {
      status: 'error',
      message: 'Too long to save. Shorten it, or split it up.',
    };
  }

  try {
    // RLS (editor or owner) decides both the read and the update.
    const updated = await asUser(session.user.id, async (tx) => {
      const files = await libraryFiles(tx, locationId);
      // URLs only to recognize the editor's PDF links; 'store' writes ids.
      const html = sanitizeContent(
        raw,
        files.map(({ path, ...f }) => ({ ...f, url: publicFileUrl(path) })),
        'store',
      );
      return tx
        .update(locations)
        .set({ [CONTENT_COLUMNS[section]]: html })
        .where(eq(locations.id, locationId))
        .returning({ id: locations.id });
    });
    if (!updated.length) return { status: 'error', message: 'Not allowed.' };
  } catch (err) {
    if (pgCode(err).code === '42501') {
      return { status: 'error', message: 'Not allowed.' };
    }
    throw err;
  }

  updateTag(LOCATIONS_TAG);
  refresh();
  return {
    status: 'saved',
    message: `Saved ${CONTENT_SECTION_LABELS[section]}.`,
  };
}
