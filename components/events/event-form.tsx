'use client';

import {
  startTransition,
  useActionState,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { saveEvent, type SaveEventState } from '@/app/(site)/events/actions';
import { Button } from '@/components/ui/button';
import { FieldError, FormStatus } from '@/components/ui/field-error';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RichTextEditor } from '@/components/ui/rich-text-editor';
import { focusFirstInvalid } from '@/hooks/use-unsaved-changes-guard';
import { EVENT_LIMITS, type EventField } from '@/lib/events';
import type { FileLimits } from '@/lib/files';
import type { EditorEvent, EditorFile } from '@/lib/types';
import { EventWhenFields } from './event-when-fields';

/**
 * Add (no `event`) or edit one event. Times are Cleveland local
 * (EventWhenFields). The
 * description editor offers the location's Files; site-wide events
 * (`locationId` null) get the plain toolbar.
 */
export function EventForm({
  locationId,
  event,
  files,
  limits,
  onSaved,
  onCancel,
  onDirtyChange,
}: {
  locationId: string | null;
  event?: EditorEvent;
  files: EditorFile[];
  limits?: FileLimits;
  onSaved: (message: string) => void;
  onCancel: () => void;
  onDirtyChange: (dirty: boolean) => void;
}) {
  const [state, formAction, pending] = useActionState<SaveEventState, FormData>(
    saveEvent.bind(null, locationId, event?.id ?? null),
    { status: 'idle' },
  );
  const formRef = useRef<HTMLFormElement>(null);
  const id = useId();
  const ids = {
    title: `${id}-title`,
    description: `${id}-description`,
  };
  // Loaded once, like the content sections: a refresh mustn't reset input.
  const [initial] = useState(() => ({
    title: event?.title ?? '',
    description: event?.description ?? null,
  }));
  const [dirty, setDirty] = useState(false);

  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);
  useEffect(() => {
    // The parent closes the form (and clears its dirty flag) on save.
    if (state.status === 'saved') {
      onSaved(state.message);
    } else if (state.status === 'error') {
      focusFirstInvalid(formRef.current);
    }
    // onSaved is the parent's; only a new result matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  const errors: Partial<Record<EventField, string>> =
    state.status === 'error' ? (state.errors ?? {}) : {};
  const invalid = (f: EventField, errorId: string) =>
    errors[f]
      ? { 'aria-invalid': true as const, 'aria-describedby': errorId }
      : {};

  return (
    <form
      ref={formRef}
      onSubmit={(e) => {
        // Manual submit: a plain `action` resets the form afterwards.
        e.preventDefault();
        const formData = new FormData(e.currentTarget);
        startTransition(() => formAction(formData));
      }}
      aria-label={event ? `Edit ${event.title}` : 'New event'}
      className="flex flex-col gap-4 rounded-md border border-border p-4"
    >
      <div className="flex flex-col gap-1">
        <Label htmlFor={ids.title}>Title</Label>
        <Input
          id={ids.title}
          name="title"
          required
          maxLength={EVENT_LIMITS.title}
          autoComplete="off"
          defaultValue={initial.title}
          onChange={() => setDirty(true)}
          {...invalid('title', `${ids.title}-error`)}
        />
        <FieldError id={`${ids.title}-error`}>{errors.title}</FieldError>
      </div>

      <EventWhenFields
        idPrefix={id}
        startsAt={event?.starts_at}
        endsAt={event?.ends_at}
        errors={errors}
        onChange={() => setDirty(true)}
      />

      <div className="flex flex-col gap-1">
        <span id={`${ids.description}-label`} className="text-sm font-medium">
          Description
        </span>
        <p
          id={`${ids.description}-help`}
          className="text-sm text-muted-foreground"
        >
          What’s happening, who it’s for, what to bring.
          {locationId && ' Images and PDFs come from this location’s Files.'}
        </p>
        <RichTextEditor
          id={ids.description}
          name="description"
          defaultValue={initial.description}
          labelledBy={`${ids.description}-label`}
          describedBy={`${ids.description}-help`}
          onChange={() => setDirty(true)}
          content={
            locationId && limits ? { locationId, files, limits } : undefined
          }
        />
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? 'Saving…' : event ? 'Save event' : 'Add event'}
        </Button>
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <FormStatus tone="error" className="flex-1">
          {state.status === 'error' && state.message}
        </FormStatus>
      </div>
    </form>
  );
}
