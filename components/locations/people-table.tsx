'use client';

import { startTransition, useActionState, useId, useState } from 'react';
import { Eye, EyeOff, Star, Trash2 } from 'lucide-react';
import {
  type PeopleActionState,
  removePerson,
  setContact,
  setOwner,
} from '@/app/(site)/locations/people-actions';
import { EditPersonButton } from '@/components/locations/person-dialog';
import {
  CHECK_LABEL,
  CHECKBOX,
  focusPeopleHeading,
  idle,
} from '@/components/locations/person-form';
import { Button } from '@/components/ui/button';
import { ConfirmButton, ConfirmDialog } from '@/components/ui/confirm-button';
import { FormStatus } from '@/components/ui/field-error';
import { Label } from '@/components/ui/label';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { formatPhone } from '@/lib/format';
import {
  CONTACT_ROLE_LABELS,
  effectiveRole,
  roleOptions,
} from '@/lib/locations';
import type { Category, LocationPerson } from '@/lib/types';

type Bound = (
  locationId: string,
  prev: PeopleActionState,
  formData: FormData,
) => Promise<PeopleActionState>;

export const personLabel = (p: LocationPerson) =>
  p.name ?? p.email ?? p.phone ?? 'Unnamed';

/**
 * One row per person; below lg each row is a card with labelled values. The
 * roles are explicit because `display: block` drops the native table ones.
 */
export function PeopleTable({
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
  const hasRoles = roleOptions(category).length > 0;
  const primary = people.find((p) => p.contact?.listing.is_primary);
  return (
    <div className="flex flex-col gap-2">
      <p className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted-foreground">
        <span className="inline-flex items-center gap-1.5">
          <Eye aria-hidden className="size-4 text-foreground" /> Shown publicly
        </span>
        <span className="inline-flex items-center gap-1.5">
          <EyeOff aria-hidden className="size-4" /> Private
        </span>
      </p>
      <Table
        role="table"
        aria-labelledby="people-heading"
        className="block lg:table"
      >
        <TableHeader role="rowgroup" className="hidden lg:table-header-group">
          <TableRow role="row">
            <TableHead role="columnheader">Name</TableHead>
            {hasRoles && <TableHead role="columnheader">Role</TableHead>}
            <TableHead role="columnheader">Email</TableHead>
            <TableHead role="columnheader">Phone</TableHead>
            <TableHead role="columnheader">Primary</TableHead>
            {editor && <TableHead role="columnheader">Editor</TableHead>}
            <TableHead role="columnheader">
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody
          role="rowgroup"
          className="flex flex-col gap-3 lg:table-row-group"
        >
          {people.map((p) => (
            <PersonRow
              key={p.key}
              locationId={locationId}
              category={category}
              person={p}
              editor={editor}
              hasRoles={hasRoles}
              otherPrimary={
                primary && primary.key !== p.key ? personLabel(primary) : null
              }
            />
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

/** A value's cell; the card layout shows the column name beside it. */
function Cell({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <TableCell
      role="cell"
      className="flex items-start gap-3 px-0 py-1 lg:table-cell lg:px-2 lg:py-3"
    >
      <span className="w-16 shrink-0 text-muted-foreground lg:hidden">
        {label}
      </span>
      <div className="min-w-0">{children}</div>
    </TableCell>
  );
}

const None = () => (
  <span className="text-muted-foreground">
    <span aria-hidden>—</span>
    <span className="sr-only">None</span>
  </span>
);

/** A value and whether the public sees it (`shown` null: not a contact). */
function Shared({
  shown,
  children,
}: {
  shown: boolean | null;
  children: React.ReactNode;
}) {
  const Icon = shown ? Eye : EyeOff;
  return (
    <span className="inline-flex items-start gap-1.5">
      <span className="min-w-0 [overflow-wrap:anywhere]">{children}</span>
      {shown !== null && (
        <>
          <Icon
            aria-hidden
            className={`mt-0.5 size-4 shrink-0 ${shown ? '' : 'text-muted-foreground'}`}
          />
          <span className="sr-only">
            {shown ? '(shown publicly)' : '(private)'}
          </span>
        </>
      )}
    </span>
  );
}

function PersonRow({
  locationId,
  category,
  person,
  editor,
  hasRoles,
  otherPrimary,
}: {
  locationId: string;
  category: Category;
  person: LocationPerson;
  editor: boolean;
  hasRoles: boolean;
  otherPrimary: string | null;
}) {
  const label = personLabel(person);
  const listing = person.contact?.listing;
  const role = listing ? effectiveRole(category, listing.role) : null;
  // A "Show as" name is what's public, not the real one.
  const alias =
    listing?.show_name &&
    listing.public_name &&
    listing.public_name !== person.name
      ? listing.public_name
      : null;

  return (
    <TableRow
      role="row"
      className="block rounded-md border border-border p-3 lg:table-row lg:rounded-none lg:border-0 lg:border-b lg:p-0"
    >
      <TableCell
        role="rowheader"
        className="block px-0 pb-1 pt-0 text-base font-medium lg:table-cell lg:px-2 lg:py-3 lg:text-sm"
      >
        <Shared
          shown={listing && person.name ? listing.show_name && !alias : null}
        >
          {label}
        </Shared>
        {alias && (
          <div className="text-sm font-normal text-muted-foreground">
            <Shared shown>Shown as “{alias}”</Shared>
          </div>
        )}
      </TableCell>
      {hasRoles && (
        <Cell label="Role">{role ? CONTACT_ROLE_LABELS[role] : <None />}</Cell>
      )}
      <Cell label="Email">
        {person.email ? (
          <Shared shown={listing ? listing.show_email : null}>
            {person.email}
          </Shared>
        ) : (
          <None />
        )}
      </Cell>
      <Cell label="Phone">
        {person.phone ? (
          <Shared shown={listing ? listing.show_phone : null}>
            <span className="lg:whitespace-nowrap">
              {formatPhone(person.phone)}
            </span>
          </Shared>
        ) : (
          <None />
        )}
      </Cell>
      <Cell label="Primary">
        {listing?.is_primary ? (
          <span className="inline-flex items-center gap-1 font-semibold text-brand">
            <Star aria-hidden className="size-3.5 fill-current" />
            Primary
          </span>
        ) : (
          <None />
        )}
      </Cell>
      {editor && (
        <TableCell
          role="cell"
          className="block px-0 py-1 lg:table-cell lg:px-2 lg:py-0.5"
        >
          <Toggle
            locationId={locationId}
            action={setOwner}
            checked={person.owner != null}
            label="Editor"
            person={label}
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
        </TableCell>
      )}
      <TableCell
        role="cell"
        className="block px-0 pb-0 pt-1 lg:table-cell lg:px-2 lg:py-0.5"
      >
        {/* gap-4: keep the destructive action clear of Edit. */}
        <div className="flex items-center justify-between gap-4 lg:justify-end">
          {person.contact ? (
            <EditPersonButton
              locationId={locationId}
              category={category}
              person={person}
              editor={editor}
              label={label}
              otherPrimary={otherPrimary}
            />
          ) : (
            person.owner && (
              <AddAsContact
                locationId={locationId}
                userId={person.owner.user_id}
                label={label}
              />
            )
          )}
          <RemoveButton locationId={locationId} person={person} label={label} />
        </div>
      </TableCell>
    </TableRow>
  );
}

/** An editor of this location who isn't one of its contacts yet. */
function AddAsContact({
  locationId,
  userId,
  label,
}: {
  locationId: string;
  userId: string;
  label: string;
}) {
  const [state, formAction, pending] = useActionState(
    async (prev: PeopleActionState, formData: FormData) => {
      const next = await setContact(locationId, prev, formData);
      // The row is replaced by a contact row, and this button with it.
      if (next.status === 'done') focusPeopleHeading();
      return next;
    },
    idle,
  );

  function add() {
    const formData = new FormData();
    formData.set('user_id', userId);
    formData.set('on', '1');
    startTransition(() => formAction(formData));
  }

  return (
    <div className="flex flex-col gap-1">
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={pending}
        aria-label={`Add ${label} as contact`}
        onClick={add}
      >
        {pending ? 'Adding…' : 'Add as contact'}
      </Button>
      <FormStatus tone="error">
        {state.status === 'error' && state.message}
      </FormStatus>
    </div>
  );
}

/** A checkbox that saves on change. */
function Toggle({
  locationId,
  action,
  checked,
  label,
  person,
  disabled,
  title,
  hidden,
  confirmOff,
}: {
  locationId: string;
  action: Bound;
  checked: boolean;
  label: string;
  /** Whose row this is, for screen readers. */
  person: string;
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
      <Label htmlFor={id} className={`${CHECK_LABEL} min-w-11`}>
        <input
          id={id}
          type="checkbox"
          className={CHECKBOX}
          checked={checked}
          disabled={disabled || pending}
          onChange={onChange}
        />
        {/* The column header names it in the table layout. */}
        <span>
          <span className="lg:sr-only">{label}</span>
          <span className="sr-only">: {person}</span>
        </span>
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
        size="icon"
        variant="ghost"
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
        <Trash2 aria-hidden />
      </ConfirmButton>
      <FormStatus tone={state.status === 'error' ? 'error' : 'info'}>
        {pending ? 'Removing…' : state.status === 'error' && state.message}
      </FormStatus>
    </div>
  );
}
