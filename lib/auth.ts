import 'server-only';
import { passkey } from '@better-auth/passkey';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { nextCookies } from 'better-auth/next-js';
import { emailOTP } from 'better-auth/plugins/email-otp';
import { clientIp, INTERNAL_RANGES } from './client-ip';
import { db } from './db';
import * as authSchema from './db/auth-schema';
import { reconcileUserContact } from './db/contacts';
import { sendEmail } from './email';
import { takeCodeSlot } from './send-limits';

const SITE_NAME = 'Cleveland Food System Map';
const baseURL = process.env.BETTER_AUTH_URL;

const OTP_SUBJECT = {
  'sign-in': 'Your sign-in code',
  'email-verification': 'Verify your email',
  'forget-password': 'Reset your password',
  'change-email': 'Confirm your new email',
} as const;

// Guesses and code requests per IP and path; resets after 15 quiet minutes.
// Ten because people signing up together may share one wifi address.
const STRICT = { window: 15 * 60, max: 10 };
const STRICT_PATHS = ['/sign-in/email', '/sign-up/email'];
// With no visitor IP, BetterAuth counts everyone together: leave room, so one
// person can't lock out the rest.
const SHARED_FACTOR = 20;

// Every endpoint that emails a code, all with the address in body.email.
const CODE_PATHS = [
  '/email-otp/send-verification-otp',
  '/email-otp/request-password-reset',
  '/forget-password/email-otp',
  '/send-verification-email',
  '/sign-up/email',
];

// Sign-up is open: email code, password, Google and Facebook all create
// accounts. Signed in != editor — write access and PII require a row in
// `editors` (npm run add-editor).
export const auth = betterAuth({
  appName: SITE_NAME,
  baseURL,
  secret: process.env.BETTER_AUTH_SECRET,
  database: drizzleAdapter(db, { provider: 'pg', schema: authSchema }),
  emailAndPassword: {
    enabled: true,
    // Verified by emailed code (emailOTP below), not a link. Password
    // sign-in is refused until then.
    requireEmailVerification: true,
  },
  // Entering the emailed code signs you in — no second step.
  emailVerification: { autoSignInAfterVerification: true },
  socialProviders: {
    google: {
      clientId: process.env.GOOGLE_CLIENT_ID!,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
    },
    facebook: {
      clientId: process.env.FACEBOOK_CLIENT_ID!,
      clientSecret: process.env.FACEBOOK_CLIENT_SECRET!,
    },
  },
  advanced: {
    // Without this, a forwarded chain ("visitor, proxy") counts as no IP.
    ipAddress: { trustedProxies: INTERNAL_RANGES },
  },
  // On in production builds only (BetterAuth's default). In the database, so
  // restarts and other instances share the counts.
  rateLimit: {
    storage: 'database',
    customRules: {
      '/get-session': false,
      '/**': (request, current) => {
        const { pathname } = new URL(request.url);
        const rule = STRICT_PATHS.some((p) => pathname.endsWith(p))
          ? STRICT
          : current;
        return clientIp(request.headers.get('x-forwarded-for'))
          ? rule
          : { ...rule, max: rule.max * SHARED_FACTOR };
      },
    },
  },
  hooks: {
    // Codes per address, whatever IPs ask. Before the endpoint runs, so the
    // last code sent still works; and whether or not there's an account, so
    // the answer doesn't tell.
    before: createAuthMiddleware(async (ctx) => {
      if (!CODE_PATHS.includes(ctx.path)) return;
      const email: unknown = ctx.body?.email;
      if (typeof email === 'string' && !(await takeCodeSlot(email))) {
        throw new APIError('TOO_MANY_REQUESTS', {
          message: 'Too many codes sent to that email. Try again in an hour.',
        });
      }
    }),
  },
  // A verified email claims the contact with that address (lib/db/contacts.ts);
  // an email change carries the claimed contact along. Never blocks sign-in.
  databaseHooks: {
    user: {
      create: { after: (u) => claimContact(u) },
      update: { after: (u) => claimContact(u) },
    },
  },
  account: {
    // Google verifies emails, so a Google sign-in with an existing email
    // joins that user (and its editor row). Facebook emails aren't reliably
    // verified — no auto-linking for it.
    accountLinking: { enabled: true, trustedProviders: ['google'] },
  },
  plugins: [
    // Default sign-in. Also handles password-account verification and
    // password resets, so every emailed thing is a 6-digit code.
    emailOTP({
      // Applies to each of its endpoints, requesting and entering codes alike.
      rateLimit: STRICT,
      overrideDefaultEmailVerification: true,
      sendVerificationOnSignUp: true,
      sendVerificationOTP: async ({ email, otp, type }) => {
        await sendEmail({
          to: email,
          subject: `${OTP_SUBJECT[type]} — ${SITE_NAME}`,
          text: `Your code is ${otp}\n\nIt expires in 5 minutes. If you didn't ask for it, ignore this email.`,
        });
      },
    }),
    passkey({
      rpName: SITE_NAME,
      // WebAuthn binds passkeys to the hostname: localhost in dev,
      // clevelandfoodsystem.land in production.
      rpID: baseURL ? new URL(baseURL).hostname : undefined,
      origin: baseURL ?? null,
    }),
    nextCookies(), // must be last
  ],
});

async function claimContact(u: {
  id: string;
  email: string;
  emailVerified: boolean;
}) {
  try {
    await reconcileUserContact(db, u);
  } catch (e) {
    console.error('contact link failed for user', u.id, e);
  }
}
