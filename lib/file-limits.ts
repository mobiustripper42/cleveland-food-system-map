import 'server-only';
import type { FileLimits } from '@/lib/files';

export type { FileLimits };

const MB = 1024 * 1024;

function positive(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === '') return fallback;
  const n = Number(raw);
  if (Number.isFinite(n) && n > 0) return n;
  console.warn(`${name}=${raw} is not a positive number; using ${fallback}.`);
  return fallback;
}

/**
 * Per-location file library limits, from env (see .env.example). Server-only:
 * the edit page passes them to the client as props, and file-actions.ts
 * enforces them. A missing or invalid value falls back to the default.
 */
export function getFileLimits(): FileLimits {
  return {
    maxFiles: Math.floor(positive('LOCATION_MAX_FILES', 10)),
    maxStorageBytes: Math.round(positive('LOCATION_MAX_STORAGE_MB', 250) * MB),
    maxUploadBytes: Math.round(positive('FILE_MAX_UPLOAD_MB', 10) * MB),
  };
}
