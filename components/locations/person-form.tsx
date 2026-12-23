'use client';

/** The People tab's add/edit form, and bits shared with its table. */
import {
  startTransition,
  useActionState,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { Check, EyeOff } from 'lucide-react';
import {
  addPerson,
  type PeopleActionState,
  type PersonField,
  saveContact,
} from '@/app/(site)/locations/people-actions';
import { ContactCard } from '@/components/locations/contact-card';
import { Button } from '@/components/ui/button';
import { FieldError, FormStatus } from '@/components/ui/field-error';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { focusFirstInvalid } from '@/hooks/use-unsaved-changes-guard';
import { exposed } from '@/lib/contact-listing';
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

export const idle: PeopleActionState = { status: 'idle' };

/** Checkbox sized for touch, inside its label so the label is the hit area. */
export const CHECKBOX = 'size-5 shrink-0 cursor-pointer accent-foreground';
export const CHECK_LABEL =
  'flex min-h-11 cursor-pointer items-center gap-3 font-normal';

/** Marks an input invalid when the last error names it. */
export function invalid(
  state: PeopleActionState,
  name: PersonField,
  id: string,
) {
  const bad = state.status === 'error' && state.field === name;
  return {
    'aria-invalid': bad || undefined,
    'aria-describedby': bad ? `${id}-error` : undefined,
  };
}

export function PersonFieldError({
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
export const formMessage = (state: PeopleActionState) =>
  state.status === 'idle' || (state.status === 'error' && state.field)
    ? null
    : state.message;

/** A removed row takes focus with it: park focus on the section heading. */
export const focusPeopleHeading = () =>
  document.getElementById('people-heading')?.focus();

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

const NEW_LISTING: ContactListing = {
  is_primary: false,
  role: null,
  public_name: null,
  show_name: false,
  show_email: false,
  show_phone: false,
};

/**
 * Add (`person` null) or edit a contact: their own details (when the caller
 * may edit them), then how this location lists them — primary, role, what's
 * public. A live preview shows exactly what visitors will see.
 */
export function PersonForm({
  locationId,
  category,
  person,
  editor,
  otherPrimary,
  onDirtyChange,
  onCancel,
  onDone,
}: {
  locationId: string;
  category: Category;
  person: LocationPerson | null;
  editor: boolean;
  /** Label of this location's primary contact, when it's someone else. */
  otherPrimary: string | null;
  onDirtyChange: (dirty: boolean) => void;
  /** Cancel/Close: asks first when there are unsaved changes. */
  onCancel: () => void;
  /** Saved: close right away. */
  onDone: (message: string) => void;
}) {
  const id = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const roles = roleOptions(category);
  const contact = person?.contact ?? null;
  const claimed = contact?.claimed ?? false;
  const editable = contact?.editable ?? true;
  const publishable = contact?.publishable ?? true;
  // A location's first contact starts as its primary one.
  const initial = contact?.listing ?? {
    ...NEW_LISTING,
    is_primary: !otherPrimary,
  };

  // Details this caller may not newly show; ones already public can stay.
  const locked = (x: 'name' | 'email' | 'phone') =>
    !publishable && !exposed(initial).includes(x);
  const needsAlias = locked('name');

  const [isPrimary, setIsPrimary] = useState(initial.is_primary);
  const [role, setRole] = useState(effectiveRole(category, initial.role) ?? '');
  const [showName, setShowName] = useState(initial.show_name);
  const [publicName, setPublicName] = useState(initial.public_name ?? '');
  const [showEmail, setShowEmail] = useState(initial.show_email);
  const [showPhone, setShowPhone] = useState(initial.show_phone);
  const [name, setName] = useState(person?.name ?? '');
  const [email, setEmail] = useState(person?.email ?? '');
  const [phone, setPhone] = useState(
    person?.phone ? formatPhone(person.phone) : '',
  );
  // Adding only: someone can be a contact, an editor, or both.
  const [asContact, setAsContact] = useState(true);
  const [asOwner, setAsOwner] = useState(false);
  // Wraps a setter so any edit marks the form dirty.
  const edit =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      set(v);
      onDirtyChange(true);
    };

  const [state, formAction, pending] = useActionState(
    async (prev: PeopleActionState, formData: FormData) => {
      const save = contact ? saveContact : addPerson;
      const next = await save(locationId, prev, formData);
      if (next.status === 'done') {
        onDirtyChange(false);
        // Keep an edit's swap note readable: close only on a plain save.
        if (!contact || next.message === 'Saved.') onDone(next.message);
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
  const realName = editable ? name.trim() : (person?.name ?? '');
  const realEmail = editable ? email.trim() : (person?.email ?? '');
  const realPhone = editable ? phone.trim() : (person?.phone ?? '');
  const preview = {
    name: showName
      ? publicName.trim() || (needsAlias ? null : realName) || null
      : null,
    email: showEmail && realEmail ? realEmail : null,
    phone:
      showPhone && realPhone ? (normalizePhone(realPhone) ?? realPhone) : null,
  };
  const listed = Boolean(preview.name || preview.email || preview.phone);

  const ids = {
    primaryHint: `${id}-primary-hint`,
    ownerHint: `${id}-owner-hint`,
    publicName: `${id}-public-name`,
    name: `${id}-name`,
    email: `${id}-email`,
    phone: `${id}-phone`,
  };

  return (
    <form
      ref={formRef}
      onSubmit={onSubmit}
      aria-label="Contact"
      className="flex flex-col gap-5"
    >
      {contact && <input type="hidden" name="contact_id" value={contact.id} />}
      {editable && <input type="hidden" name="details" value="1" />}

      {editable ? (
        <fieldset className="flex flex-col gap-3">
          <legend className="mb-1 font-medium">Contact details</legend>
          <div className="flex flex-col gap-1">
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
          <div className="flex flex-col gap-3 sm:flex-row">
            <div className="flex flex-1 flex-col gap-1">
              <Label htmlFor={ids.email}>Email</Label>
              {/* A claimed email mirrors the account's sign-in email: not sent. */}
              <Input
                id={ids.email}
                name={claimed ? undefined : 'email'}
                type="email"
                maxLength={254}
                autoComplete="off"
                value={email}
                onChange={(e) => edit(setEmail)(e.currentTarget.value)}
                // disabled (not readOnly) so it looks locked; with no name it
                // isn't submitted either way.
                disabled={claimed}
                aria-invalid={
                  invalid(state, 'email', ids.email)['aria-invalid']
                }
                aria-describedby={
                  invalid(state, 'email', ids.email)['aria-describedby'] ??
                  (claimed || !contact ? `${ids.email}-note` : undefined)
                }
              />
              <PersonFieldError state={state} name="email" id={ids.email} />
              {(claimed || !contact) && (
                <p
                  id={`${ids.email}-note`}
                  className="text-sm text-muted-foreground"
                >
                  {claimed
                    ? 'Locked: this contact is linked to an account, so its email follows their sign-in email.'
                    : editor
                      ? 'If we already have a contact with this email, their saved details are kept.'
                      : 'Some emails can only be added by a site editor.'}
                </p>
              )}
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
          {claimed
            ? 'Name, email, and phone come from their account.'
            : 'Name, email, and phone are shared with other locations, so only an editor can change them.'}
        </p>
      )}

      {!contact &&
        (editor ? (
          <fieldset>
            <legend className="mb-1 font-medium">Add them as</legend>
            <div className="flex flex-wrap gap-x-6">
              <Label className={CHECK_LABEL}>
                <input
                  type="checkbox"
                  name="contact"
                  className={CHECKBOX}
                  checked={asContact}
                  onChange={(e) => edit(setAsContact)(e.currentTarget.checked)}
                />
                Contact
              </Label>
              <Label className={CHECK_LABEL}>
                <input
                  type="checkbox"
                  name="owner"
                  className={CHECKBOX}
                  checked={asOwner}
                  onChange={(e) => edit(setAsOwner)(e.currentTarget.checked)}
                  aria-describedby={asOwner ? ids.ownerHint : undefined}
                />
                Editor
              </Label>
            </div>
            {asOwner && (
              <p id={ids.ownerHint} className="text-sm text-muted-foreground">
                Needs an email. They can edit this location, and an account is
                created if they don’t have one — they sign in with an emailed
                code or Google using that address.
              </p>
            )}
          </fieldset>
        ) : (
          <input type="hidden" name="contact" value="on" />
        ))}

      {asContact && (
        <>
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
                What they share is also shown on the map.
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
              {!publishable &&
                ' Only a site editor can make more of their details public.'}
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
                  aria-required={needsAlias || undefined}
                  placeholder={(!needsAlias && realName) || 'e.g. Garden team'}
                  value={publicName}
                  onChange={(e) => edit(setPublicName)(e.currentTarget.value)}
                  aria-invalid={
                    invalid(state, 'public_name', ids.publicName)[
                      'aria-invalid'
                    ]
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
                  {needsAlias
                    ? 'Required. Shown instead of their real name.'
                    : 'Optional. Leave blank to use their name.'}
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
              locked={locked('email')}
            />
            <ShareBox
              name="show_phone"
              label="Phone"
              value={realPhone && formatPhone(realPhone)}
              checked={showPhone}
              onChange={edit(setShowPhone)}
              locked={locked('phone')}
            />
          </fieldset>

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
                ? 'On the location’s page and the map.'
                : 'On the location’s page.'}
            </p>
          </div>
        </>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? 'Saving…' : contact ? 'Save' : 'Add'}
        </Button>
        <Button type="button" variant="outline" onClick={onCancel}>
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
  locked,
}: {
  name: string;
  label: string;
  value: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  allowEmpty?: boolean;
  /** Private, and this caller may not change that. */
  locked?: boolean;
}) {
  const off = locked || (!value && !allowEmpty);
  return (
    <Label className={`${CHECK_LABEL} ${off ? 'cursor-not-allowed' : ''}`}>
      <input
        type="checkbox"
        name={name}
        className={CHECKBOX}
        // An empty or locked field can still be unchecked, never checked.
        checked={checked}
        disabled={off && !checked}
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
