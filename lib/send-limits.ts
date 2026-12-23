import 'server-only';
import { createHmac } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { db } from '@/lib/db';
import { contactLimits } from '@/lib/db/schema';

/**
 * Limits on the emails strangers can make us send: contact-form messages and
 * sign-in codes. (Per-IP limits on sign-in are BetterAuth's, lib/auth.ts.)
 * Counted in Postgres so restarts and other instances share them. Fixed windows:
 * the first message starts one.
 */
const LIMITS = {
  ip: { max: 5, minutes: 60 },
  recipient: { max: 20, minutes: 24 * 60 },
  code: { max: 10, minutes: 60 },
} as const;

type Limit = keyof typeof LIMITS;

/** Hashed so the table holds no addresses. */
const keyFor = (limit: Limit, value: string) =>
  createHmac('sha256', process.env.BETTER_AUTH_SECRET!)
    .update(`contact-limit:${limit}:${value.trim().toLowerCase()}`)
    .digest('base64url');

/** Counts one message; false when that's over the limit. One atomic upsert. */
async function take(limit: Limit, value: string): Promise<boolean> {
  const { max, minutes } = LIMITS[limit];
  const until = sql`now() + make_interval(mins => ${minutes})`;
  const expired = sql`${contactLimits.expires_at} <= now()`;
  const [row] = await db
    .insert(contactLimits)
    .values({ key: keyFor(limit, value), count: 1, expires_at: until })
    .onConflictDoUpdate({
      target: contactLimits.key,
      set: {
        count: sql`case when ${expired} then 1 else ${contactLimits.count} + 1 end`,
        expires_at: sql`case when ${expired} then ${until} else ${contactLimits.expires_at} end`,
      },
    })
    .returning({ count: contactLimits.count });
  return row.count <= max;
}

/** Expired rows are only clutter: skip any another request holds. */
const deleteExpired = () =>
  db.execute(sql`
    delete from ${contactLimits} where key in (
      select key from ${contactLimits} where expires_at <= now()
      for update skip locked
    )`);

/** Counts one emailed code to this address; false when it's had too many. */
export async function takeCodeSlot(email: string): Promise<boolean> {
  await deleteExpired();
  return take('code', email);
}

/**
 * Takes a slot for one contact message, or names the limit it hit. The IP goes first,
 * so a blocked sender can't use up the recipient's quota. `ip` null (unknown):
 * only the recipient limit applies, rather than everyone sharing one bucket.
 */
export async function takeContactSlot(
  ip: string | null,
  recipient: string,
): Promise<'ip' | 'recipient' | null> {
  await deleteExpired();
  if (ip && !(await take('ip', ip))) return 'ip';
  if (!(await take('recipient', recipient))) return 'recipient';
  return null;
}
