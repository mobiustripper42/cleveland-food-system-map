'use client';

import {
  startTransition,
  useActionState,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { Check, Eye, EyeOff, Star } from 'lucide-react';
import { ContactCard } from '@/components/locations/contact-card';
import { Button } from '@/components/ui/button';
import { ConfirmButton, ConfirmDialog } from '@/components/ui/confirm-button';
import { FieldError, FormStatus } from '@/components/ui/field-error';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  focusFirstInvalid,
  useUnsavedChangesGuard,
} from '@/hooks/use-unsaved-changes-guard';
import {
  addPerson,
  type PeopleActionState,
  type PersonField,
  removePerson,
  saveContact,
  setContact,
  setOwner,
} from '@/app/(site)/locations/people-actions';
import type { ContactListing } from '@/lib/db/queries';
import { formatPhone } from '@/lib/format';
import {
  CONTACT_ROLE_LABELS,
  type ContactRole,
  contactLabel,
  effectiveRole,
  PUBLIC_NAME_MAX,
  roleOptions,
} from '@/lib/locations';
import { normalizePhone } from '@/lib/phone';
import type { Category, LocationPerson } from '@/lib/types';

const idle: PeopleActionState = { status: 'idle' };

type Bound = (
  locationId: string,
  prev: PeopleActionState,
  formData: FormData,
) => Promise<PeopleActionState>;

/** Checkbox sized for touch, inside its label so the label is the hit area. */
const CHECKBOX = 'size-5 shrink-0 cursor-pointer accent-foreground';
const CHECK_LABEL =
  'flex min-h-11 cursor-pointer items-center gap-3 font-normal';

/** Marks an input invalid when the last error names it. */
function invalid(state: PeopleActionState, name: PersonField, id: string) {
  const bad = state.status === 'error' && state.field === name;
  return {
    'aria-invalid': bad || undefined,
    'aria-describedby': bad ? `${id}-error` : undefined,
  };
}

function PersonFieldError({
  state,
  name,
  id,
}: {
  state: PeopleActionState;
  name: PersonField;
  id: string;
}) {
  return (
    <FieldError id={`${id}-error`}>
      {state.status === 'error' && state.field === name && state.message}
    </FieldError>
  );
}

/** Form-level message, unless it's already shown under a field. */
const formMessage = (state: PeopleActionState) =>
  state.status === 'idle' || (state.status === 'error' && state.field)
    ? null
    : state.message;

/** A removed row takes focus with it: park focus on the section heading. */
const focusPeopleHeading = () =>
  document.getElementById('people-heading')?.focus();

/**
 * Contacts and owners for one location as a single list of people. Editors
 * see both roles; a location's owners see and manage its contacts only.
 */
export function LocationPeople({
  locationId,
  category,
  people,
  editor,
}: {
  locationId: string;
  category: Category;
  people: LocationPerson[];
  editor: boolean;
}) {
  const primary = people.find((p) => p.contact?.listing.is_primary);
  return (
    <section aria-labelledby="people-heading" className="flex flex-col gap-3">
      <div>
        <h2
          id="people-heading"
          tabIndex={-1}
          className="text-lg font-semibold focus:outline-none"
        >
          {editor ? 'People' : 'Contacts'}
        </h2>
        <p className="text-sm text-muted-foreground">
          Contacts are private unless you choose what to show — use Edit on each
          one. The primary contact appears on the map.
          {editor &&
            ' Editors may change this location’s details but not publish, unpublish, or archive it.'}
        </p>
      </div>

      {people.length > 0 ? (
        <ul className="flex flex-col divide-y divide-foreground/10 border-y border-foreground/10">
          {people.map((p) => (
            <PersonRow
              key={p.key}
              locationId={locationId}
              category={category}
              person={p}
              editor={editor}
              otherPrimary={
                primary && primary.key !== p.key
                  ? (primary.name ?? primary.email ?? 'another contact')
                  : null
              }
            />
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">
          No one yet. Add someone below.
        </p>
      )}

      <AddPersonForm locationId={locationId} editor={editor} />
    </section>
  );
}

function PersonRow({
  locationId,
  category,
  person,
  editor,
  otherPrimary,
}: {
  locationId: string;
  category: Category;
  person: LocationPerson;
  editor: boolean;
  /** Label of this location's primary contact, when it's someone else. */
  otherPrimary: string | null;
}) {
  const [editing, setEditing] = useState(false);
  const editRef = useRef<HTMLButtonElement>(null);
  const label = person.name ?? person.email ?? person.phone ?? 'Unnamed';
  const listing = person.contact?.listing;
  const role = listing ? effectiveRole(category, listing.role) : null;

  function close() {
    setEditing(false);
    // The editor unmounts with focus inside it: hand focus back.
    requestAnimationFrame(() => editRef.current?.focus());
  }

  return (
    <li className="flex flex-col gap-2 py-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 font-medium break-words">
            <span>{label}</span>
            {listing?.is_primary && (
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-brand">
                <Star aria-hidden className="size-3.5 fill-current" />
                Primary
              </span>
            )}
            {role && (
              <span className="rounded border border-foreground/20 px-1.5 py-0.5 text-xs font-normal">
                {CONTACT_ROLE_LABELS[role]}
              </span>
            )}
          </p>
          {person.name && person.email && (
            <p className="text-sm break-all">{person.email}</p>
          )}
          {person.phone && (
            <p className="text-sm">{formatPhone(person.phone)}</p>
          )}
          {listing && <PublicSummary person={person} listing={listing} />}
          {person.contact?.claimed && (
            <p className="text-sm text-muted-foreground">
              Linked account — they can also edit their details on their account
              page.
            </p>
          )}
        </div>
        {/* gap-4: keep the destructive action clear of Edit. */}
        <div className="flex flex-wrap items-center gap-4">
          {person.contact && (
            <Button
              ref={editRef}
              type="button"
              size="sm"
              variant="outline"
              aria-expanded={editing}
              onClick={() => (editing ? close() : setEditing(true))}
            >
              {editing ? 'Close' : 'Edit'}
            </Button>
          )}
          <RemoveButton locationId={locationId} person={person} label={label} />
        </div>
      </div>

      <div className="flex flex-wrap gap-x-6">
        <Toggle
          locationId={locationId}
          action={setContact}
          checked={person.contact != null}
          label="Contact"
          // Only an owner row (editors) can gain a contact here.
          disabled={!person.contact && !person.owner}
          hidden={{
            contact_id: person.contact?.id,
            user_id: person.owner?.user_id,
          }}
        />
        {editor && (
          <Toggle
            locationId={locationId}
            action={setOwner}
            checked={person.owner != null}
            label="Editor"
            disabled={!person.owner && !person.email}
            title={
              !person.owner && !person.email ? 'Needs an email' : undefined
            }
            confirmOff={{
              title: `Stop ${label} editing this location?`,
              description:
                'They lose edit access right away. You can give it back later.',
              confirmLabel: 'Remove access',
            }}
            hidden={{
              user_id: person.owner?.user_id,
              email: person.email ?? undefined,
            }}
          />
        )}
      </div>

      {editing && person.contact && (
        <ContactEditor
          locationId={locationId}
          category={category}
          person={person}
          contact={person.contact}
          otherPrimary={otherPrimary}
          onDone={close}
        />
      )}
    </li>
  );
}

/** One line: what the public sees for this contact, or that it's private. */
function PublicSummary({
  person,
  listing,
}: {
  person: LocationPerson;
  listing: ContactListing;
}) {
  const parts: string[] = [];
  const shownName = listing.public_name || person.name;
  if (listing.show_name && shownName) {
    parts.push(
      listing.public_name ? `name (as “${listing.public_name}”)` : 'name',
    );
  }
  if (listing.show_email && person.email) parts.push('email');
  if (listing.show_phone && person.phone) parts.push('phone');

  const Icon = parts.length ? Eye : EyeOff;
  return (
    <p className="mt-1 flex items-start gap-1.5 text-sm text-muted-foreground">
      <Icon aria-hidden className="mt-0.5 size-4 shrink-0" />
      <span>
        {parts.length ? `Public: ${parts.join(', ')}` : 'Not shown publicly'}
      </span>
    </p>
  );
}

/** Radio styled as a chip; the check icon marks the choice without color. */
const CHIP =
  'inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full border border-foreground/20 px-4 text-sm font-normal has-[:checked]:border-foreground has-[:checked]:bg-foreground has-[:checked]:text-background has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-offset-2';

function RoleChip({
  name,
  value,
  checked,
  onChange,
  children,
}: {
  name: string;
  value: string;
  checked: boolean;
  onChange: (value: string) => void;
  children: React.ReactNode;
}) {
  return (
    <label className={CHIP}>
      <input
        type="radio"
        name={name}
        value={value}
        checked={checked}
        onChange={() => onChange(value)}
        className="sr-only"
      />
      {checked && <Check aria-hidden className="size-4" />}
      {children}
    </label>
  );
}

/**
 * How this location lists one contact — primary, role, what's public — plus
 * the contact's own details when the caller may edit them. A live preview
 * shows exactly what visitors will see.
 */
function ContactEditor({
  locationId,
  category,
  person,
  contact,
  otherPrimary,
  onDone,
}: {
  locationId: string;
  category: Category;
  person: LocationPerson;
  contact: NonNullable<LocationPerson['contact']>;
  otherPrimary: string | null;
  onDone: () => void;
}) {
  const id = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const roles = roleOptions(category);
  const initial = contact.listing;

  const [isPrimary, setIsPrimary] = useState(initial.is_primary);
  const [role, setRole] = useState(effectiveRole(category, initial.role) ?? '');
  const [showName, setShowName] = useState(initial.show_name);
  const [publicName, setPublicName] = useState(initial.public_name ?? '');
  const [showEmail, setShowEmail] = useState(initial.show_email);
  const [showPhone, setShowPhone] = useState(initial.show_phone);
  const [name, setName] = useState(person.name ?? '');
  const [email, setEmail] = useState(person.email ?? '');
  const [phone, setPhone] = useState(
    person.phone ? formatPhone(person.phone) : '',
  );
  const [dirty, setDirty] = useState(false);
  useUnsavedChangesGuard(dirty);
  // Wraps a setter so any edit marks the form dirty.
  const edit =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      set(v);
      setDirty(true);
    };

  const [state, formAction, pending] = useActionState(
    async (prev: PeopleActionState, formData: FormData) => {
      const next = await saveContact(locationId, prev, formData);
      if (next.status === 'done') {
        setDirty(false);
        // Keep the swap note readable: close only on a plain save.
        if (next.message === 'Saved.') onDone();
      }
      return next;
    },
    idle,
  );
  useEffect(() => {
    if (state.status === 'error') focusFirstInvalid(formRef.current);
  }, [state]);

  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    startTransition(() => formAction(formData));
  }

  function pickRole(value: string) {
    edit(setRole)(value);
    // Leader of a location with no primary yet: they're the obvious one.
    if (value === 'leader' && !otherPrimary) setIsPrimary(true);
  }

  // Values as saved (an empty details field clears it).
  const realName = contact.editable ? name.trim() : (person.name ?? '');
  const realEmail = contact.editable ? email.trim() : (person.email ?? '');
  const realPhone = contact.editable ? phone.trim() : (person.phone ?? '');
  const preview = {
    name: showName ? publicName.trim() || realName || null : null,
    email: showEmail && realEmail ? realEmail : null,
    phone:
      showPhone && realPhone ? (normalizePhone(realPhone) ?? realPhone) : null,
  };
  const listed = Boolean(preview.name || preview.email || preview.phone);

  const ids = {
    primaryHint: `${id}-primary-hint`,
    publicName: `${id}-public-name`,
    name: `${id}-name`,
    email: `${id}-email`,
    phone: `${id}-phone`,
  };

  return (
    <form
      ref={formRef}
      onSubmit={onSubmit}
      aria-label={`Edit ${person.name ?? person.email ?? 'contact'}`}
      className="mt-1 flex flex-col gap-5 rounded-md border border-foreground/10 p-3 sm:p-4"
    >
      <input type="hidden" name="contact_id" value={contact.id} />
      {contact.editable && <input type="hidden" name="details" value="1" />}

      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 font-medium">On this location</legend>
        <div>
          <Label className={CHECK_LABEL}>
            <input
              type="checkbox"
              name="is_primary"
              className={CHECKBOX}
              checked={isPrimary}
              onChange={(e) => edit(setIsPrimary)(e.currentTarget.checked)}
              aria-describedby={ids.primaryHint}
            />
            Primary contact
          </Label>
          <p id={ids.primaryHint} className="text-sm text-muted-foreground">
            Their email and phone are shown on the map.
            {isPrimary &&
              !initial.is_primary &&
              otherPrimary &&
              ` Replaces ${otherPrimary}.`}
          </p>
        </div>
        {roles.length > 0 && (
          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-medium">Role</legend>
            <div className="flex flex-wrap gap-2">
              {roles.map((r) => (
                <RoleChip
                  key={r}
                  name="role"
                  value={r}
                  checked={role === r}
                  onChange={pickRole}
                >
                  {CONTACT_ROLE_LABELS[r]}
                </RoleChip>
              ))}
              <RoleChip
                name="role"
                value=""
                checked={role === ''}
                onChange={pickRole}
              >
                None
              </RoleChip>
            </div>
            <PersonFieldError state={state} name="role" id={`${id}-role`} />
          </fieldset>
        )}
      </fieldset>

      <fieldset className="flex flex-col">
        <legend className="mb-1 font-medium">Shown publicly</legend>
        <p className="text-sm text-muted-foreground">
          Visitors see only what’s checked.
        </p>
        <ShareBox
          name="show_name"
          label="Name"
          value={realName}
          checked={showName}
          onChange={edit(setShowName)}
          // A "Show as" name works without a real one.
          allowEmpty
        />
        {showName && (
          <div className="mb-2 ml-8 flex flex-col gap-1">
            <Label htmlFor={ids.publicName}>Show as</Label>
            <Input
              id={ids.publicName}
              name="public_name"
              maxLength={PUBLIC_NAME_MAX}
              autoComplete="off"
              placeholder={realName || 'e.g. Garden team'}
              value={publicName}
              onChange={(e) => edit(setPublicName)(e.currentTarget.value)}
              aria-invalid={
                invalid(state, 'public_name', ids.publicName)['aria-invalid']
              }
              aria-describedby={
                invalid(state, 'public_name', ids.publicName)[
                  'aria-describedby'
                ] ?? `${ids.publicName}-hint`
              }
            />
            <p
              id={`${ids.publicName}-hint`}
              className="text-sm text-muted-foreground"
            >
              Optional. Leave blank to use their name.
            </p>
            <PersonFieldError
              state={state}
              name="public_name"
              id={ids.publicName}
            />
          </div>
        )}
        {!showName && (
          // Kept when hidden so unchecking Name doesn't lose it.
          <input type="hidden" name="public_name" value={publicName} />
        )}
        <ShareBox
          name="show_email"
          label="Email"
          value={realEmail}
          checked={showEmail}
          onChange={edit(setShowEmail)}
        />
        <ShareBox
          name="show_phone"
          label="Phone"
          value={realPhone && formatPhone(realPhone)}
          checked={showPhone}
          onChange={edit(setShowPhone)}
        />
      </fieldset>

      {contact.editable ? (
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-1 font-medium">Contact details</legend>
          {/* A claimed email mirrors the account's sign-in email: not sent. */}
          <div className="flex flex-col gap-1">
            <Label htmlFor={ids.email}>Email</Label>
            <Input
              id={ids.email}
              name={contact.claimed ? undefined : 'email'}
              type="email"
              maxLength={254}
              autoComplete="off"
              value={email}
              onChange={(e) => edit(setEmail)(e.currentTarget.value)}
              // disabled (not readOnly) so it looks locked; with no name it
              // isn't submitted either way.
              disabled={contact.claimed}
              {...(contact.claimed
                ? { 'aria-describedby': `${ids.email}-note` }
                : invalid(state, 'email', ids.email))}
            />
            <PersonFieldError state={state} name="email" id={ids.email} />
            {contact.claimed && (
              <p
                id={`${ids.email}-note`}
                className="text-sm text-muted-foreground"
              >
                Locked: this contact is linked to an account, so its email
                follows their sign-in email.
              </p>
            )}
          </div>
          <div className="flex flex-col gap-3 sm:flex-row">
            <div className="flex flex-1 flex-col gap-1">
              <Label htmlFor={ids.name}>Name</Label>
              <Input
                id={ids.name}
                name="name"
                maxLength={200}
                autoComplete="off"
                value={name}
                onChange={(e) => edit(setName)(e.currentTarget.value)}
                {...invalid(state, 'name', ids.name)}
              />
              <PersonFieldError state={state} name="name" id={ids.name} />
            </div>
            <div className="flex flex-1 flex-col gap-1">
              <Label htmlFor={ids.phone}>Phone</Label>
              <Input
                id={ids.phone}
                name="phone"
                type="tel"
                autoComplete="off"
                value={phone}
                onChange={(e) => edit(setPhone)(e.currentTarget.value)}
                {...invalid(state, 'phone', ids.phone)}
              />
              <PersonFieldError state={state} name="phone" id={ids.phone} />
            </div>
          </div>
        </fieldset>
      ) : (
        <p className="text-sm text-muted-foreground">
          {contact.claimed
            ? 'Name, email, and phone come from their account.'
            : 'Name, email, and phone are shared with other locations, so only an editor can change them.'}
        </p>
      )}

      <div className="rounded-md bg-muted p-3">
        <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          What visitors see
        </p>
        {listed ? (
          <ContactCard
            as="div"
            contact={preview}
            label={contactLabel(category, {
              is_primary: isPrimary,
              role: (role || null) as ContactRole | null,
            })}
          />
        ) : (
          <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
            <EyeOff aria-hidden className="size-4" />
            Not listed publicly.
          </p>
        )}
        <p className="mt-2 text-sm text-muted-foreground">
          {isPrimary
            ? 'On the location’s page. The map shows the email and phone, without the name.'
            : 'On the location’s page.'}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? 'Saving…' : 'Save'}
        </Button>
        <Button type="button" variant="outline" onClick={onDone}>
          {state.status === 'done' ? 'Close' : 'Cancel'}
        </Button>
        <FormStatus tone={state.status === 'done' ? 'success' : 'error'}>
          {formMessage(state)}
        </FormStatus>
      </div>
    </form>
  );
}

/** A "shown publicly" checkbox with the value it would show. */
function ShareBox({
  name,
  label,
  value,
  checked,
  onChange,
  allowEmpty,
}: {
  name: string;
  label: string;
  value: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  allowEmpty?: boolean;
}) {
  const empty = !value && !allowEmpty;
  return (
    <Label className={`${CHECK_LABEL} ${empty ? 'cursor-not-allowed' : ''}`}>
      <input
        type="checkbox"
        name={name}
        className={CHECKBOX}
        // An empty field can still be unchecked, never checked.
        checked={checked}
        disabled={empty && !checked}
        onChange={(e) => onChange(e.currentTarget.checked)}
      />
      <span className="min-w-0">
        {label}
        <span className="ml-2 break-all text-muted-foreground">
          {value || 'none on file'}
        </span>
      </span>
    </Label>
  );
}

/** A checkbox that saves on change. */
function Toggle({
  locationId,
  action,
  checked,
  label,
  disabled,
  title,
  hidden,
  confirmOff,
}: {
  locationId: string;
  action: Bound;
  checked: boolean;
  label: string;
  disabled?: boolean;
  title?: string;
  hidden: Record<string, string | undefined>;
  /** Ask before unchecking (it takes something away). */
  confirmOff?: { title: string; description: string; confirmLabel: string };
}) {
  const id = useId();
  const [state, formAction, pending] = useActionState(
    action.bind(null, locationId),
    idle,
  );
  const [confirming, setConfirming] = useState(false);

  function save(on: boolean) {
    const formData = new FormData();
    for (const [k, v] of Object.entries(hidden)) if (v) formData.set(k, v);
    formData.set('on', on ? '1' : '');
    startTransition(() => formAction(formData));
  }

  function onChange(e: React.ChangeEvent<HTMLInputElement>) {
    const on = e.currentTarget.checked;
    if (!on && confirmOff) setConfirming(true);
    else save(on);
  }

  return (
    <div className="flex flex-wrap items-center gap-x-3" title={title}>
      <Label htmlFor={id} className={CHECK_LABEL}>
        <input
          id={id}
          type="checkbox"
          className={CHECKBOX}
          checked={checked}
          disabled={disabled || pending}
          onChange={onChange}
        />
        {label}
      </Label>
      <FormStatus tone={state.status === 'error' ? 'error' : 'info'}>
        {pending ? 'Saving…' : state.status === 'error' && state.message}
      </FormStatus>
      {confirmOff && (
        <ConfirmDialog
          open={confirming}
          onOpenChange={setConfirming}
          {...confirmOff}
          onConfirm={() => save(false)}
        />
      )}
    </div>
  );
}

function RemoveButton({
  locationId,
  person,
  label,
}: {
  locationId: string;
  person: LocationPerson;
  label: string;
}) {
  const [state, formAction, pending] = useActionState(
    async (prev: PeopleActionState, formData: FormData) => {
      const next = await removePerson(locationId, prev, formData);
      if (next.status === 'done') focusPeopleHeading();
      return next;
    },
    idle,
  );

  function remove() {
    const formData = new FormData();
    if (person.contact) formData.set('contact_id', person.contact.id);
    if (person.owner) formData.set('user_id', person.owner.user_id);
    startTransition(() => formAction(formData));
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <ConfirmButton
        size="sm"
        disabled={pending}
        aria-label={`Remove ${label}`}
        title={`Remove ${label} from this location?`}
        description={
          person.owner
            ? 'They stop being listed here and lose edit access.'
            : 'They stop being listed as a contact here. Their details stay on any other locations.'
        }
        onConfirm={remove}
      >
        {pending ? 'Removing…' : 'Remove'}
      </ConfirmButton>
      <FormStatus tone="error">
        {state.status === 'error' && state.message}
      </FormStatus>
    </div>
  );
}

function AddPersonForm({
  locationId,
  editor,
}: {
  locationId: string;
  editor: boolean;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const [state, formAction, pending] = useActionState(
    async (prev: PeopleActionState, formData: FormData) => {
      const next = await addPerson(locationId, prev, formData);
      if (next.status === 'done') formRef.current?.reset();
      return next;
    },
    idle,
  );
  useEffect(() => {
    if (state.status === 'error') focusFirstInvalid(formRef.current);
  }, [state]);

  // Manual submit so a validation error keeps what was typed; reset on success.
  function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    startTransition(() => formAction(formData));
  }

  return (
    <form
      ref={formRef}
      onSubmit={onSubmit}
      className="flex flex-col gap-3"
      aria-labelledby="add-person-heading"
    >
      <h3 id="add-person-heading" className="font-medium">
        {editor ? 'Add a person' : 'Add a contact'}
      </h3>
      <div className="flex flex-col gap-1">
        <Label htmlFor="person-email">Email</Label>
        <Input
          id="person-email"
          name="email"
          type="email"
          maxLength={254}
          autoComplete="off"
          placeholder="someone@example.org"
          {...invalid(state, 'email', 'person-email')}
        />
        <PersonFieldError state={state} name="email" id="person-email" />
      </div>
      <div className="flex flex-col gap-3 sm:flex-row">
        <div className="flex flex-1 flex-col gap-1">
          <Label htmlFor="person-name">Name</Label>
          <Input
            id="person-name"
            name="name"
            maxLength={200}
            autoComplete="off"
            {...invalid(state, 'name', 'person-name')}
          />
          <PersonFieldError state={state} name="name" id="person-name" />
        </div>
        <div className="flex flex-1 flex-col gap-1">
          <Label htmlFor="person-phone">Phone</Label>
          <Input
            id="person-phone"
            name="phone"
            type="tel"
            autoComplete="off"
            {...invalid(state, 'phone', 'person-phone')}
          />
          <PersonFieldError state={state} name="phone" id="person-phone" />
        </div>
      </div>
      {editor ? (
        <fieldset className="flex flex-wrap gap-x-6">
          <legend className="sr-only">Roles</legend>
          <Label htmlFor="person-contact" className={CHECK_LABEL}>
            <input
              id="person-contact"
              name="contact"
              type="checkbox"
              className={CHECKBOX}
              defaultChecked
            />
            Contact
          </Label>
          <Label htmlFor="person-owner" className={CHECK_LABEL}>
            <input
              id="person-owner"
              name="owner"
              type="checkbox"
              className={CHECKBOX}
            />
            Editor
          </Label>
        </fieldset>
      ) : (
        <input type="hidden" name="contact" value="on" />
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? 'Adding…' : 'Add'}
        </Button>
        <FormStatus tone={state.status === 'done' ? 'success' : 'error'}>
          {formMessage(state)}
        </FormStatus>
      </div>
      <p className="text-sm text-muted-foreground">
        Entering an email of an existing contact will add them as a link with
        their existing details.
        {editor &&
          ' When someone is added as an Editor, an account is created if they don’t have one — they sign in with an emailed code or Google using that address.'}
      </p>
    </form>
  );
}
