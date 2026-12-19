'use client';

import { startTransition, useActionState, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import { setContact } from '@/app/(site)/locations/people-actions';
import {
  focusPeopleHeading,
  idle,
  PersonForm,
} from '@/components/locations/person-form';
import { Button } from '@/components/ui/button';
import { ConfirmButton, ConfirmDialog } from '@/components/ui/confirm-button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { FormStatus } from '@/components/ui/field-error';
import { useUnsavedChangesGuard } from '@/hooks/use-unsaved-changes-guard';
import type { Category, LocationPerson } from '@/lib/types';

type FormHandlers = {
  onDirtyChange: (dirty: boolean) => void;
  onCancel: () => void;
  close: () => void;
};

/** A button and the dialog it opens; asks before dropping unsaved changes. */
function PersonDialog({
  trigger,
  title,
  description,
  onOpen,
  children,
}: {
  trigger: React.ReactElement;
  title: string;
  description: string;
  onOpen?: () => void;
  children: (handlers: FormHandlers) => React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  useUnsavedChangesGuard(dirty);

  function close() {
    setDirty(false);
    setOpen(false);
  }
  function requestClose() {
    if (dirty) setConfirming(true);
    else close();
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) return requestClose();
        onOpen?.();
        setOpen(true);
      }}
    >
      <DialogTrigger asChild ref={triggerRef}>
        {trigger}
      </DialogTrigger>
      <DialogContent
        onCloseAutoFocus={(e) => {
          // The row is gone (no longer a contact), and its Edit button too.
          if (triggerRef.current?.isConnected) return;
          e.preventDefault();
          focusPeopleHeading();
        }}
      >
        <DialogHeader>
          <DialogTitle className="[overflow-wrap:anywhere]">
            {title}
          </DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {children({ onDirtyChange: setDirty, onCancel: requestClose, close })}
        <ConfirmDialog
          open={confirming}
          onOpenChange={setConfirming}
          title="Discard changes?"
          description="What you entered hasn’t been saved."
          confirmLabel="Discard"
          cancelLabel="Keep editing"
          onConfirm={close}
        />
      </DialogContent>
    </Dialog>
  );
}

/** "Add a contact", with the result of the last add beside it. */
export function AddPersonButton({
  locationId,
  category,
  editor,
  otherPrimary,
}: {
  locationId: string;
  category: Category;
  editor: boolean;
  /** Label of this location's primary contact, if it has one. */
  otherPrimary: string | null;
}) {
  const [added, setAdded] = useState('');
  return (
    <div className="flex flex-col gap-2">
      <PersonDialog
        trigger={
          <Button type="button" className="self-start">
            <Plus aria-hidden />
            Add a contact
          </Button>
        }
        title="Add a contact"
        description="Contacts are private unless you choose what to show."
        onOpen={() => setAdded('')}
      >
        {({ close, ...handlers }) => (
          <PersonForm
            locationId={locationId}
            category={category}
            person={null}
            editor={editor}
            otherPrimary={otherPrimary}
            {...handlers}
            onDone={(message) => {
              setAdded(message);
              close();
            }}
          />
        )}
      </PersonDialog>
      <FormStatus tone="success">{added}</FormStatus>
    </div>
  );
}

/** A contact row's Edit button. */
export function EditPersonButton({
  locationId,
  category,
  person,
  editor,
  label,
  otherPrimary,
}: {
  locationId: string;
  category: Category;
  person: LocationPerson;
  editor: boolean;
  label: string;
  /** Label of this location's primary contact, when it's someone else. */
  otherPrimary: string | null;
}) {
  return (
    <PersonDialog
      trigger={
        <Button
          type="button"
          size="sm"
          variant="outline"
          aria-label={`Edit ${label}`}
        >
          Edit
        </Button>
      }
      title={`Edit ${label}`}
      description="Contacts are private unless you choose what to show."
    >
      {({ close, ...handlers }) => (
        <>
          <PersonForm
            locationId={locationId}
            category={category}
            person={person}
            editor={editor}
            otherPrimary={otherPrimary}
            {...handlers}
            onDone={close}
          />
          {person.owner && person.contact && (
            <RemoveAsContact
              locationId={locationId}
              contactId={person.contact.id}
              label={label}
            />
          )}
        </>
      )}
    </PersonDialog>
  );
}

/** For a contact who is also an editor here: unlist them, keep their access. */
function RemoveAsContact({
  locationId,
  contactId,
  label,
}: {
  locationId: string;
  contactId: string;
  label: string;
}) {
  const [state, formAction, pending] = useActionState(
    setContact.bind(null, locationId),
    idle,
  );

  function remove() {
    const formData = new FormData();
    formData.set('contact_id', contactId);
    formData.set('on', '');
    startTransition(() => formAction(formData));
  }

  return (
    <div className="flex flex-wrap items-center gap-3 border-t border-border pt-4">
      <ConfirmButton
        variant="outline"
        disabled={pending}
        title={`Remove ${label} as a contact?`}
        description="They stop being listed as a contact here, but can still edit this location."
        onConfirm={remove}
      >
        {pending ? 'Removing…' : 'Remove as contact'}
      </ConfirmButton>
      <FormStatus tone="error">
        {state.status === 'error' && state.message}
      </FormStatus>
    </div>
  );
}
