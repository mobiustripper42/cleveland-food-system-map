/**
 * Browser side of a library upload: scale images, PUT straight to R2 with
 * progress, then let the server verify and record the file. Client only.
 */
import { finishUpload, startUpload } from '@/app/(site)/locations/file-actions';
import {
  formatBytes,
  kindOfPicked,
  PROFILE_MAX_PX,
  THUMB_MAX_PX,
} from '@/lib/files';
import type { EditorFile } from '@/lib/types';

type Scaled = { blob: Blob; width: number; height: number };

function toBlob(canvas: HTMLCanvasElement, type: string): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, 0.85));
}

/** Draws `source` to fit within `maxPx` and encodes it as `type`. */
async function encode(
  source: CanvasImageSource & { width: number; height: number },
  maxPx: number,
  type: string,
): Promise<Scaled | null> {
  const ratio = Math.min(1, maxPx / Math.max(source.width, source.height));
  const width = Math.max(1, Math.round(source.width * ratio));
  const height = Math.max(1, Math.round(source.height * ratio));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, width, height);
  const blob = await toBlob(canvas, type);
  // Browsers without the encoder (older Safari for WebP) fall back to PNG.
  return blob && blob.type === type ? { blob, width, height } : null;
}

/**
 * Scales a picked photo: full (≤1600px) + thumb (≤480px), WebP where
 * supported, else JPEG. EXIF rotation is applied first.
 */
async function scaleImage(
  file: File,
): Promise<{ full: Scaled; thumb: Scaled }> {
  const bitmap = await createImageBitmap(file, {
    imageOrientation: 'from-image',
  });
  try {
    for (const type of ['image/webp', 'image/jpeg']) {
      const full = await encode(bitmap, PROFILE_MAX_PX, type);
      if (!full) continue;
      const thumb = await encode(bitmap, THUMB_MAX_PX, type);
      if (thumb) return { full, thumb };
    }
    throw new Error('encode');
  } finally {
    bitmap.close();
  }
}

/** PUT with upload progress (fetch can't report it). */
function put(
  target: { url: string; headers: Record<string, string> },
  blob: Blob,
  onProgress?: (loaded: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', target.url);
    for (const [k, v] of Object.entries(target.headers)) {
      xhr.setRequestHeader(k, v);
    }
    xhr.upload.onprogress = (e) => onProgress?.(e.loaded);
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300
        ? resolve()
        : reject(new Error(`upload ${xhr.status}`));
    xhr.onerror = () => reject(new Error('upload network'));
    xhr.send(blob);
  });
}

export type UploadStep =
  | { step: 'scaling' }
  | { step: 'uploading'; percent: number }
  | { step: 'saving' };

export class UploadError extends Error {}

/**
 * Uploads one picked file into a location's library. Throws UploadError
 * with a message fit for the user.
 */
export async function uploadLocationFile(
  locationId: string,
  file: File,
  {
    name,
    maxUploadBytes,
    setAsProfile = false,
    onStep,
  }: {
    name: string;
    /** FileLimits.maxUploadBytes — the server checks what it can again. */
    maxUploadBytes: number;
    setAsProfile?: boolean;
    onStep?: (s: UploadStep) => void;
  },
): Promise<EditorFile> {
  const kind = kindOfPicked(file);
  if (!kind || (setAsProfile && kind !== 'image')) {
    throw new UploadError(
      setAsProfile ? 'Pick an image.' : 'Only images and PDFs can be uploaded.',
    );
  }

  let blobs: Blob[];
  let dims: { width: number; height: number } | null = null;
  let start;
  if (file.size > maxUploadBytes) {
    throw new UploadError(`Files can be up to ${formatBytes(maxUploadBytes)}.`);
  }
  if (kind === 'document') {
    blobs = [file];
    start = await startUpload(locationId, { kind, bytes: file.size });
  } else {
    onStep?.({ step: 'scaling' });
    let scaled;
    try {
      scaled = await scaleImage(file);
    } catch {
      throw new UploadError("Can't read that image. Try a JPEG, PNG, or WebP.");
    }
    blobs = [scaled.full.blob, scaled.thumb.blob];
    dims = { width: scaled.full.width, height: scaled.full.height };
    start = await startUpload(locationId, {
      kind,
      contentType: scaled.full.blob.type,
      bytes: scaled.full.blob.size,
      thumbBytes: scaled.thumb.blob.size,
    });
  }
  if (start.status === 'error') throw new UploadError(start.message);

  const total = blobs.reduce((n, b) => n + b.size, 0);
  const loaded = blobs.map(() => 0);
  const report = () =>
    onStep?.({
      step: 'uploading',
      percent: Math.round((loaded.reduce((a, b) => a + b, 0) / total) * 100),
    });
  report();
  const targets = [start.full, start.thumb].filter((t) => t !== null);
  try {
    await Promise.all(
      blobs.map((blob, i) =>
        put(targets[i], blob, (n) => {
          loaded[i] = n;
          report();
        }),
      ),
    );
  } catch {
    throw new UploadError(
      'Upload failed. Check your connection and try again.',
    );
  }

  onStep?.({ step: 'saving' });
  const done = await finishUpload(locationId, {
    key: start.full.key,
    thumbKey: start.thumb?.key ?? null,
    width: dims?.width ?? null,
    height: dims?.height ?? null,
    name,
    setAsProfile,
  });
  if (done.status === 'error') throw new UploadError(done.message);
  return done.file;
}

export function stepLabel(s: UploadStep): string {
  switch (s.step) {
    case 'scaling':
      return 'Preparing…';
    case 'uploading':
      return `Uploading… ${s.percent}%`;
    case 'saving':
      return 'Saving…';
  }
}
