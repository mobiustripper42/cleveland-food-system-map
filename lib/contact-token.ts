import 'server-only';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { connection } from 'next/server';
import { getSession } from '@/lib/session';

/**
 * Contact-form timing token: `<ms timestamp>.<hmac>`, minted when the form
 * renders. A submit sooner than MIN_MS after that (a script, not a person)
 * or later than MAX_MS, or with a forged token, is dropped.
 */
const MIN_MS = 3_000;
const MAX_MS = 24 * 60 * 60 * 1000;

function sign(ts: string) {
  return createHmac('sha256', process.env.BETTER_AUTH_SECRET!)
    .update(`contact-form:${ts}`)
    .digest('base64url');
}

export function mintFormToken(now = Date.now()): string {
  const ts = String(now);
  return `${ts}.${sign(ts)}`;
}

export function checkFormToken(token: string, now = Date.now()): boolean {
  const [ts, mac] = token.split('.');
  if (!ts || !mac || !/^\d+$/.test(ts)) return false;
  const expected = Buffer.from(sign(ts));
  const given = Buffer.from(mac);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return false;
  }
  const age = now - Number(ts);
  return age >= MIN_MS && age <= MAX_MS;
}

/**
 * Per-request contact form inputs: a fresh token plus the signed-in user's
 * name/email as defaults. Call it unawaited from a prerendered page and stream
 * the result (StreamedContactForm).
 */
export async function getContactFormProps() {
  await connection(); // The token's timestamp must be the render time.
  const session = await getSession();
  return {
    token: mintFormToken(),
    defaultName: session?.user.name ?? '',
    defaultEmail: session?.user.email ?? '',
  };
}
