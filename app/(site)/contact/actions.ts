'use server';

import { headers } from 'next/headers';
import { clientIp } from '@/lib/client-ip';
import { CONTACT_LIMITS } from '@/lib/contact';
import { takeContactSlot } from '@/lib/contact-limit';
import { checkFormToken } from '@/lib/contact-token';
import {
  getContactRecipient,
  getEditorEmails,
  getPublishedLocations,
} from '@/lib/db/queries';
import { sendEmail } from '@/lib/email';
import { SITE_URL } from '@/lib/site-url';

export type ContactField = 'name' | 'email' | 'message';

export type ContactState =
  | { status: 'idle' }
  | { status: 'sent' }
  | { status: 'error'; message: string; field?: ContactField };

// Loose on purpose: the reply is the real check. No spaces, one @, a dot after it.
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const oneLine = (s: string) => s.replace(/[\r\n]+/g, ' ').trim();

/**
 * Emails a visitor's message. About a location: to its primary contact
 * (whose address the sender never sees until they reply), else to every
 * editor. General messages go to the editors. Spam traps (honeypot field,
 * timing token) answer "sent" and send nothing, so bots learn nothing. Over
 * a rate limit the sender is told: it may well be a real person.
 */
export async function sendContactMessage(
  _prev: ContactState,
  formData: FormData,
): Promise<ContactState> {
  const get = (k: string) => String(formData.get(k) ?? '').trim();

  if (get('website') || !checkFormToken(get('token'))) {
    return { status: 'sent' };
  }

  const name = oneLine(get('name'));
  const email = get('email');
  const message = get('message');
  const error = (field: ContactField, message: string): ContactState => ({
    status: 'error',
    field,
    message,
  });
  if (!name) return error('name', 'Enter your name.');
  if (name.length > CONTACT_LIMITS.name) {
    return error(
      'name',
      `Name is limited to ${CONTACT_LIMITS.name} characters.`,
    );
  }
  if (!email) return error('email', 'Enter your email so they can reply.');
  if (email.length > CONTACT_LIMITS.email || !EMAIL_RE.test(email)) {
    return error('email', 'Enter an email like name@example.com.');
  }
  if (!message) return error('message', 'Enter a message.');
  if (message.length > CONTACT_LIMITS.message) {
    return error(
      'message',
      `Message is limited to ${CONTACT_LIMITS.message} characters.`,
    );
  }

  const locationId = get('location');
  const location = locationId
    ? (await getPublishedLocations()).find((l) => l.id === locationId)
    : undefined;
  const primary = location ? await getContactRecipient(location.id) : null;
  const to = primary ?? (await getEditorEmails());
  if (to.length === 0) {
    console.error(
      'Contact form: no recipients (no primary contact, no editors)',
    );
    return {
      status: 'error',
      message: "Couldn't send your message. Try again later.",
    };
  }

  const about = location
    ? `about ${location.name} (${SITE_URL}/locations/${location.id})`
    : `from ${SITE_URL}/contact`;
  const why = location
    ? primary
      ? `You're receiving this as the primary contact for ${location.name}.`
      : `${location.name} has no primary contact, so this went to the site editors.`
    : 'Sent to the site editors.';

  try {
    const ip = clientIp((await headers()).get('x-forwarded-for'));
    const over = await takeContactSlot(ip, primary ?? 'editors');
    if (over) {
      console.warn(`Contact form: over the ${over} limit`);
      return {
        status: 'error',
        message: 'Too many messages right now. Try again later.',
      };
    }
    await sendEmail({
      to,
      replyTo: email,
      subject: location
        ? `Message about ${location.name} from ${name}`
        : `Website message from ${name}`,
      text: [
        message,
        '',
        '—',
        `From: ${name} <${email}>`,
        `Sent with the Cleveland Food System Map contact form ${about}.`,
        why,
        `Reply to this email to answer ${name}. Replying shares your email address with them.`,
      ].join('\n'),
    });
  } catch (err) {
    console.error(err);
    return {
      status: 'error',
      message: "Couldn't send your message. Try again.",
    };
  }
  return { status: 'sent' };
}
