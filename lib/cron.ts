import 'server-only';
import { timingSafeEqual } from 'node:crypto';

/**
 * Whether a request carries `Authorization: Bearer $CRON_SECRET`. The only
 * gate on /api/cron/* (public in proxy.ts); no secret set means never.
 */
export function isCronRequest(request: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 16) return false;
  const given = Buffer.from(request.headers.get('authorization') ?? '');
  const want = Buffer.from(`Bearer ${secret}`);
  return given.length === want.length && timingSafeEqual(given, want);
}
