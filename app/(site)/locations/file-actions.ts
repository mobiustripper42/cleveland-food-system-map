'use server';

import { and, eq, sql } from 'drizzle-orm';
import { refresh, updateTag } from 'next/cache';
import { asUser, db, type Tx } from '@/lib/db';
import { pgCode } from '@/lib/db/errors';
import {
  canEditLocation,
  EVENTS_TAG,
  LOCATIONS_TAG,
  toEditorFile,
} from '@/lib/db/queries';
import { events, locationFiles, locations } from '@/lib/db/schema';
import {
  cleanFileName,
  DOCUMENT_TYPE,
  fileKeyPrefix,
  IMAGE_TYPES,
  formatBytes,
  isImageType,
  type LocationFileKind,
  MAX_UPLOAD_BYTES,
  NAME_MAX,
  PROFILE_MAX_PX,
} from '@/lib/files';
import { getFileLimits } from '@/lib/file-limits';
import { contentFileIds } from '@/lib/rich-text';
import { getSession } from '@/lib/session';
import type { EditorFile } from '@/lib/types';
import { deleteObjects, headObject, presignPut, sweepPrefix } from '@/lib/r2';

type Err = { status: 'error'; message: string };
const NOT_ALLOWED: Err = { status: 'error', message: 'Not allowed.' };
const NOT_FOUND: Err = {
  status: 'error',
  message: 'That file is gone. Reload the page.',
};
const BAD_NAME: Err = {
  status: 'error',
  message: `Enter a name, up to ${NAME_MAX} characters.`,
};

/** Session + edit access (editor or owner) — the only gate on file writes. */
async function authorize(locationId: unknown): Promise<string | Err> {
  const session = await getSession();
  if (!session) return { status: 'error', message: 'Sign in again.' };
  if (typeof locationId !== 'string' || !(await canEditLocation(locationId))) {
    return NOT_ALLOWED;
  }
  return session.user.id;
}

const fileKeys = (r: { path: string; thumb_path: string | null }) =>
  r.thumb_path ? [r.path, r.thumb_path] : [r.path];

/**
 * After a commit: delete `remove` (wherever it lives — pre-library profile
 * images sit under …/profile/), then clear abandoned uploads from the library
 * prefix. Every key the DB still references is kept, since the prefix holds
 * the whole library.
 */
async function sweepLibrary(locationId: string, remove: string[] = []) {
  if (remove.length) {
    await deleteObjects(remove).catch((err) =>
      console.error('R2 delete failed', err),
    );
  }
  const live = await db
    .select({ path: locationFiles.path, thumb_path: locationFiles.thumb_path })
    .from(locationFiles)
    .where(eq(locationFiles.location_id, locationId));
  await sweepPrefix(fileKeyPrefix(locationId), {
    keep: live.flatMap(fileKeys),
  });
}

/** Files and stored bytes (full images + PDFs; thumbs aren't counted). */
async function libraryUsage(q: Tx | typeof db, locationId: string) {
  const [u] = await q
    .select({
      files: sql<number>`count(*)::int`,
      bytes: sql<number>`coalesce(sum(${locationFiles.bytes}), 0)::bigint`,
    })
    .from(locationFiles)
    .where(eq(locationFiles.location_id, locationId));
  return { files: Number(u.files), bytes: Number(u.bytes) };
}

/** Why adding `bytes` would break a limit, or null if it fits. */
function overLimit(
  usage: { files: number; bytes: number },
  bytes: number,
): string | null {
  const { maxFiles, maxStorageBytes } = getFileLimits();
  if (usage.files >= maxFiles) {
    return `This location already has ${maxFiles} files, the limit. Delete one to upload another.`;
  }
  if (usage.bytes + bytes > maxStorageBytes) {
    return `Not enough room: this location's files can total ${formatBytes(maxStorageBytes)}. Delete something first.`;
  }
  return null;
}

class LimitError extends Error {}

const validBytes = (n: unknown, max: number): n is number =>
  Number.isInteger(n) && (n as number) > 0 && (n as number) <= max;

type PresignedPut = {
  key: string;
  url: string;
  headers: Record<string, string>;
};

export type StartUploadResult =
  { status: 'ok'; full: PresignedPut; thumb: PresignedPut | null } | Err;

/**
 * Step 1: presigned PUTs — a browser-scaled image + its thumbnail, or a PDF
 * as-is. Keys are generated here, under this location's prefix, so the
 * client can't choose where its bytes land. The declared sizes are signed, so
 * R2 takes exactly that many bytes.
 */
export async function startUpload(
  locationId: string,
  file:
    | { kind: 'image'; contentType: string; bytes: number; thumbBytes: number }
    | { kind: 'document'; bytes: number },
): Promise<StartUploadResult> {
  const auth = await authorize(locationId);
  if (typeof auth !== 'string') return auth;
  const base = `${fileKeyPrefix(locationId)}${crypto.randomUUID()}`;
  const { maxUploadBytes } = getFileLimits();

  // Early, unlocked check so nobody uploads bytes that can't be kept;
  // finishUpload checks again under a lock.
  const limit = overLimit(
    await libraryUsage(db, locationId),
    Number(file?.bytes) || 0,
  );
  if (limit) return { status: 'error', message: limit };

  if (file?.kind === 'document') {
    if (!validBytes(file.bytes, maxUploadBytes)) {
      return {
        status: 'error',
        message: `Files can be up to ${formatBytes(maxUploadBytes)}.`,
      };
    }
    const key = `${base}.pdf`;
    return {
      status: 'ok',
      full: { key, ...(await presignPut(key, DOCUMENT_TYPE, file.bytes)) },
      thumb: null,
    };
  }

  if (file?.kind !== 'image' || !isImageType(file.contentType)) {
    return { status: 'error', message: 'Unsupported file type.' };
  }
  const maxImage = Math.min(MAX_UPLOAD_BYTES, maxUploadBytes);
  if (
    !validBytes(file.bytes, maxImage) ||
    !validBytes(file.thumbBytes, maxImage)
  ) {
    return { status: 'error', message: 'Image is too large after scaling.' };
  }
  const ext = IMAGE_TYPES[file.contentType];
  const fullKey = `${base}.${ext}`;
  const thumbKey = `${base}-thumb.${ext}`;
  const [full, thumb] = await Promise.all([
    presignPut(fullKey, file.contentType, file.bytes),
    presignPut(thumbKey, file.contentType, file.thumbBytes),
  ]);
  return {
    status: 'ok',
    full: { key: fullKey, ...full },
    thumb: { key: thumbKey, ...thumb },
  };
}

/** `locations/<id>/files/<uuid>.<ext>` → what it holds, or null. */
function parseKey(
  locationId: string,
  key: unknown,
): { kind: LocationFileKind; contentType: string; thumb: boolean } | null {
  if (typeof key !== 'string') return null;
  const prefix = fileKeyPrefix(locationId);
  if (!key.startsWith(prefix)) return null;
  const m = key
    .slice(prefix.length)
    .match(/^[0-9a-f-]{36}(-thumb)?\.(webp|jpg|pdf)$/);
  if (!m) return null;
  const [, thumb, ext] = m;
  if (ext === 'pdf') {
    return thumb
      ? null
      : { kind: 'document', contentType: DOCUMENT_TYPE, thumb: false };
  }
  return {
    kind: 'image',
    contentType: ext === 'webp' ? 'image/webp' : 'image/jpeg',
    thumb: !!thumb,
  };
}

const validPx = (n: unknown): n is number =>
  Number.isInteger(n) && (n as number) > 0 && (n as number) <= PROFILE_MAX_PX;

export type FinishUploadResult =
  { status: 'done'; message: string; file: EditorFile } | Err;

/**
 * Step 2, after the PUTs: verify the objects and add the library row —
 * optionally making it the profile image in the same transaction.
 */
export async function finishUpload(
  locationId: string,
  upload: {
    key: string;
    thumbKey?: string | null;
    width?: number | null;
    height?: number | null;
    name: string;
    setAsProfile?: boolean;
  },
): Promise<FinishUploadResult> {
  const auth = await authorize(locationId);
  if (typeof auth !== 'string') return auth;

  const name = cleanFileName(upload?.name);
  if (!name) return BAD_NAME;
  const main = parseKey(locationId, upload.key);
  if (!main || main.thumb)
    return { status: 'error', message: 'Invalid upload.' };

  const isImage = main.kind === 'image';
  const thumbKey = isImage ? upload.thumbKey : null;
  if (
    isImage &&
    (parseKey(locationId, thumbKey)?.contentType !== main.contentType ||
      thumbKey !== upload.key.replace(/\.(webp|jpg)$/, '-thumb.$1') ||
      !validPx(upload.width) ||
      !validPx(upload.height))
  ) {
    return { status: 'error', message: 'Invalid upload.' };
  }
  if (upload.setAsProfile && !isImage) {
    return { status: 'error', message: 'Only an image can be the photo.' };
  }
  const keys = thumbKey ? [upload.key, thumbKey] : [upload.key];

  const { maxUploadBytes } = getFileLimits();
  const max = isImage
    ? Math.min(MAX_UPLOAD_BYTES, maxUploadBytes)
    : maxUploadBytes;
  const heads = await Promise.all(keys.map((k) => headObject(k)));
  if (
    !heads.every(
      (o) =>
        o &&
        o.bytes > 0 &&
        o.bytes <= max &&
        o.contentType === main.contentType,
    )
  ) {
    await deleteObjects(keys).catch(() => {});
    return {
      status: 'error',
      message: 'Upload failed or was too large. Try again.',
    };
  }

  let row;
  try {
    row = await asUser(auth, async (tx) => {
      // Lock the location so concurrent uploads count one at a time.
      const locked = await tx
        .select({ id: locations.id })
        .from(locations)
        .where(eq(locations.id, locationId))
        .for('update');
      if (!locked.length) throw new LimitError(NOT_ALLOWED.message);
      const limit = overLimit(
        await libraryUsage(tx, locationId),
        heads[0]!.bytes,
      );
      if (limit) throw new LimitError(limit);

      const [inserted] = await tx
        .insert(locationFiles)
        .values({
          location_id: locationId,
          kind: main.kind,
          name,
          path: upload.key,
          thumb_path: thumbKey ?? null,
          content_type: main.contentType,
          bytes: heads[0]!.bytes,
          width: isImage ? upload.width : null,
          height: isImage ? upload.height : null,
        })
        .returning({
          id: locationFiles.id,
          name: locationFiles.name,
          kind: locationFiles.kind,
          path: locationFiles.path,
          thumb_path: locationFiles.thumb_path,
          content_type: locationFiles.content_type,
          bytes: locationFiles.bytes,
          width: locationFiles.width,
          height: locationFiles.height,
          created_at: locationFiles.created_at,
        });
      if (upload.setAsProfile) {
        await tx
          .update(locations)
          .set({ profile_file_id: inserted.id })
          .where(eq(locations.id, locationId));
      }
      return inserted;
    });
  } catch (err) {
    await deleteObjects(keys).catch(() => {});
    if (err instanceof LimitError) {
      return { status: 'error', message: err.message };
    }
    if (pgCode(err).code === '42501') return NOT_ALLOWED;
    throw err;
  }

  await sweepLibrary(locationId);
  if (upload.setAsProfile) updateTag(LOCATIONS_TAG);
  refresh();
  return {
    status: 'done',
    message: upload.setAsProfile ? 'Photo saved.' : `Uploaded “${name}”.`,
    file: toEditorFile(row),
  };
}

export type FileActionState =
  { status: 'idle' } | { status: 'done'; message: string } | Err;

/** Renames a library file. Only `name` is updatable (column grant). */
export async function renameFile(
  locationId: string,
  fileId: string,
  rawName: string,
): Promise<FileActionState> {
  const auth = await authorize(locationId);
  if (typeof auth !== 'string') return auth;
  const name = cleanFileName(rawName);
  if (!name) return BAD_NAME;

  const updated = await asUser(auth, (tx) =>
    tx
      .update(locationFiles)
      .set({ name })
      .where(
        and(
          eq(locationFiles.id, String(fileId)),
          eq(locationFiles.location_id, locationId),
        ),
      )
      .returning({ id: locationFiles.id }),
  );
  if (!updated.length) return NOT_FOUND;
  refresh();
  return { status: 'done', message: `Renamed to “${name}”.` };
}

/**
 * Deletes a library file: row first (the FK clears a profile pointer to it),
 * then its objects in R2.
 */
export async function deleteFile(
  locationId: string,
  fileId: string,
): Promise<FileActionState> {
  const auth = await authorize(locationId);
  if (typeof auth !== 'string') return auth;

  const result = await asUser(auth, async (tx) => {
    const [loc] = await tx
      .select({
        profile_file_id: locations.profile_file_id,
        about: locations.about,
        history: locations.history,
      })
      .from(locations)
      .where(eq(locations.id, locationId));
    const eventRows = await tx
      .select({ description: events.description })
      .from(events)
      .where(eq(events.location_id, locationId));
    const removed = await tx
      .delete(locationFiles)
      .where(
        and(
          eq(locationFiles.id, String(fileId)),
          eq(locationFiles.location_id, locationId),
        ),
      )
      .returning({
        name: locationFiles.name,
        path: locationFiles.path,
        thumb_path: locationFiles.thumb_path,
      });
    return {
      removed,
      // Public pages change too: the profile photo, or content showing it.
      public:
        loc?.profile_file_id === fileId ||
        contentFileIds(loc?.about).includes(fileId) ||
        contentFileIds(loc?.history).includes(fileId),
      // An event description showing it.
      events: eventRows.some((e) =>
        contentFileIds(e.description).includes(fileId),
      ),
    };
  });
  const [file] = result.removed;
  if (!file) return NOT_FOUND;

  await sweepLibrary(locationId, fileKeys(file));
  if (result.public) updateTag(LOCATIONS_TAG);
  if (result.events) updateTag(EVENTS_TAG);
  refresh();
  return { status: 'done', message: `Deleted “${file.name}”.` };
}

/**
 * Points the location's profile image at one of its library images, or
 * clears it (null). The file itself stays in the library.
 */
export async function setProfileFile(
  locationId: string,
  fileId: string | null,
): Promise<FileActionState> {
  const auth = await authorize(locationId);
  if (typeof auth !== 'string') return auth;

  const result = await asUser(auth, async (tx) => {
    if (fileId !== null) {
      const [file] = await tx
        .select({ kind: locationFiles.kind })
        .from(locationFiles)
        .where(
          and(
            eq(locationFiles.id, String(fileId)),
            eq(locationFiles.location_id, locationId),
          ),
        );
      if (!file) return NOT_FOUND;
      if (file.kind !== 'image') {
        return {
          status: 'error',
          message: 'Only an image can be the photo.',
        } as Err;
      }
    }
    // The composite FK also guarantees the file is this location's.
    const updated = await tx
      .update(locations)
      .set({ profile_file_id: fileId })
      .where(eq(locations.id, locationId))
      .returning({ id: locations.id });
    return updated.length ? null : NOT_ALLOWED;
  });
  if (result) return result;

  updateTag(LOCATIONS_TAG);
  refresh();
  return {
    status: 'done',
    message: fileId
      ? 'Photo set.'
      : 'Photo removed. The file is still in Files.',
  };
}
