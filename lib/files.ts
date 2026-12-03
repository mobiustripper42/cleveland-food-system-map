/**
 * Location file library rules, shared by the upload UI (client) and its
 * server actions. Type-only schema import keeps Drizzle out of the client
 * bundle.
 */
import type { locationFileKind } from '@/lib/db/schema';

export type LocationFileKind = (typeof locationFileKind.enumValues)[number];

export const FILE_KIND_LABELS: Record<LocationFileKind, string> = {
  image: 'Image',
  document: 'PDF',
};

/** Longest edge after browser-side scaling. */
export const PROFILE_MAX_PX = 1600;
export const THUMB_MAX_PX = 480;

/** Ceiling per stored image object, after scaling. A 1600px WebP is typically 150–400 KB. */
export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;
/**
 * Per-location limits. Configured by env and read on the server
 * (lib/file-limits.ts); the edit page hands them to the client.
 */
export type FileLimits = {
  /** Files in one location's library. */
  maxFiles: number;
  /** Total stored bytes in one location's library (thumbs not counted). */
  maxStorageBytes: number;
  /** Largest file an editor may pick (a PDF, or an image before scaling). */
  maxUploadBytes: number;
};

/** What the browser may hand back from canvas.toBlob → key extension. */
export const IMAGE_TYPES = {
  'image/webp': 'webp',
  'image/jpeg': 'jpg',
} as const;
export type ImageType = keyof typeof IMAGE_TYPES;

export const DOCUMENT_TYPE = 'application/pdf';

export function isImageType(v: unknown): v is ImageType {
  return typeof v === 'string' && Object.hasOwn(IMAGE_TYPES, v);
}

/** File input `accept`: any image the browser can decode, plus PDF. */
export const ACCEPT = `image/*,${DOCUMENT_TYPE}`;

/** Which kind a picked file becomes, or null if it isn't allowed. */
export function kindOfPicked(file: {
  type: string;
  name: string;
}): LocationFileKind | null {
  if (file.type === DOCUMENT_TYPE || /\.pdf$/i.test(file.name)) {
    return 'document';
  }
  // HEIC often arrives with an empty type; let the decoder decide.
  if (file.type.startsWith('image/') || /\.(heic|heif)$/i.test(file.name)) {
    return 'image';
  }
  return null;
}

export const NAME_MAX = 100;

/** Trimmed, collapsed name, or null if empty / too long. */
export function cleanFileName(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const name = v.replace(/\s+/g, ' ').trim();
  return name && name.length <= NAME_MAX ? name : null;
}

/** "spring_flyer-2026.pdf" → "spring flyer 2026". */
export function defaultFileName(fileName: string): string {
  const base = fileName.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ');
  return (
    base.replace(/\s+/g, ' ').trim().slice(0, NAME_MAX).trim() || 'Untitled'
  );
}

/** "1.2 MB", "340 KB". */
export function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** R2 prefix for one location's library (trailing slash). */
export function fileKeyPrefix(locationId: string): string {
  return `locations/${locationId}/files/`;
}
