'use client';

import { CircleCheck } from 'lucide-react';
import Link from 'next/link';
import {
  startTransition,
  Suspense,
  use,
  useActionState,
  useEffect,
  useRef,
  useState,
} from 'react';
import { Button } from '@/components/ui/button';
import { FieldError, FormStatus } from '@/components/ui/field-error';
import { fieldClass, Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { focusFirstInvalid } from '@/hooks/use-unsaved-changes-guard';
import { CONTACT_LIMITS } from '@/lib/contact';
import {
  type ContactField,
  type ContactState,
  sendContactMessage,
} from '@/app/(site)/contact/actions';

const idle: ContactState = { status: 'idle' };

/** Per-request form inputs: the timing token and the signed-in user's name/email. */
export type ContactFormProps = {
  token: string;
  defaultName: string;
  defaultEmail: string;
};

/**
 * The contact form, general (to the editors) or about a location (to its
 * primary contact, else the editors). `embedded`: shown on the location's own
 * page, so the sent state doesn't offer a way back to it.
 */
export function ContactForm({
  token,
  location,
  defaultName,
  defaultEmail,
  embedded = false,
}: ContactFormProps & {
  location?: { id: string; name: string };
  embedded?: boolean;
}) {
  const [state, formAction, pending] = useActionState(sendContactMessage, idle);
  const formRef = useRef<HTMLFormElement>(null);
  const sentRef = useRef<HTMLDivElement>(null);
  const [length, setLength] = useState(0);

  useEffect(() => {
    if (state.status === 'error') focusFirstInvalid(formRef.current);
    if (state.status === 'sent') sentRef.current?.focus();
  }, [state]);

  const fieldError = (f: ContactField) =>
    state.status === 'error' && state.field === f ? state.message : null;
  const invalid = (f: ContactField) => ({
    'aria-invalid': fieldError(f) ? true : undefined,
    'aria-describedby': fieldError(f) ? `contact-${f}-error` : undefined,
  });

  if (state.status === 'sent') {
    return (
      <div
        ref={sentRef}
        tabIndex={-1}
        role="status"
        className="rounded-md border p-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <p className="flex items-start gap-2 text-base font-semibold">
          <CircleCheck aria-hidden className="mt-0.5 size-5 shrink-0" />
          Message sent.
        </p>
        <p className="mt-1 text-base text-muted-foreground md:text-sm">
          Any reply will come to your email.
        </p>
        <div className="mt-2 flex flex-wrap gap-x-6">
          {location && !embedded && (
            <Link
              href={`/locations/${location.id}`}
              className="link inline-flex min-h-11 items-center"
            >
              Back to {location.name}
            </Link>
          )}
          <Link href="/" className="link inline-flex min-h-11 items-center">
            Back to the map
          </Link>
        </div>
      </div>
    );
  }

  // Submit manually: a plain `action={…}` resets the form after every
  // submit, which would wipe what was typed on a validation error.
  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    startTransition(() => formAction(formData));
  }

  return (
    <form
      ref={formRef}
      onSubmit={onSubmit}
      noValidate
      className="relative flex flex-col gap-4"
    >
      <input type="hidden" name="token" value={token} />
      {location && <input type="hidden" name="location" value={location.id} />}

      <div className="flex flex-col gap-1">
        <Label htmlFor="contact-name">Your name</Label>
        <Input
          id="contact-name"
          name="name"
          required
          defaultValue={defaultName}
          maxLength={CONTACT_LIMITS.name}
          autoComplete="name"
          {...invalid('name')}
        />
        <FieldError id="contact-name-error">{fieldError('name')}</FieldError>
      </div>

      <div className="flex flex-col gap-1">
        <Label htmlFor="contact-email">Your email</Label>
        <Input
          id="contact-email"
          name="email"
          type="email"
          required
          defaultValue={defaultEmail}
          maxLength={CONTACT_LIMITS.email}
          autoComplete="email"
          spellCheck={false}
          {...invalid('email')}
        />
        <FieldError id="contact-email-error">{fieldError('email')}</FieldError>
      </div>

      {/* Honeypot: off-screen and out of the tab order, so people never fill
          it. Not display:none — some bots skip hidden fields. The server
          answers "sent" and drops the message if it has a value. */}
      <div
        aria-hidden
        className="pointer-events-none absolute -left-[9999px] top-0 h-px w-px overflow-hidden"
      >
        <label htmlFor="contact-website">Website</label>
        <input
          id="contact-website"
          name="website"
          type="text"
          tabIndex={-1}
          autoComplete="off"
        />
      </div>

      <div className="flex flex-col gap-1">
        <Label htmlFor="contact-message">Message</Label>
        <textarea
          id="contact-message"
          name="message"
          required
          rows={6}
          maxLength={CONTACT_LIMITS.message}
          onChange={(e) => setLength(e.currentTarget.value.length)}
          className={fieldClass}
          {...invalid('message')}
        />
        <FieldError id="contact-message-error">
          {fieldError('message')}
        </FieldError>
        {length > CONTACT_LIMITS.message * 0.8 && (
          <p className="text-sm text-muted-foreground">
            {CONTACT_LIMITS.message - length} characters left
          </p>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? 'Sending…' : 'Send message'}
        </Button>
        <FormStatus tone="error">
          {state.status === 'error' && !state.field && state.message}
        </FormStatus>
      </div>
    </form>
  );
}

function Streamed({
  props,
  ...rest
}: {
  props: Promise<ContactFormProps>;
  location: { id: string; name: string };
}) {
  return <ContactForm {...use(props)} {...rest} embedded />;
}

/**
 * The form on a prerendered page: its token and defaults are per request, so
 * they stream in (pass getContactFormProps() unawaited).
 */
export function StreamedContactForm(props: {
  props: Promise<ContactFormProps>;
  location: { id: string; name: string };
}) {
  return (
    <Suspense fallback={<p className="py-4 text-muted-foreground">Loading…</p>}>
      <Streamed {...props} />
    </Suspense>
  );
}
