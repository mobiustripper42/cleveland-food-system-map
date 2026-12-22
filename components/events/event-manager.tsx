'use client';

import {
  Ban,
  Eye,
  EyeOff,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useState, useTransition } from 'react';
import {
  deleteEvent,
  type EventActionState,
  setEventCancelled,
  setEventHidden,
  syncEvents,
} from '@/app/(site)/events/actions';
import { Button } from '@/components/ui/button';
import { ConfirmButton } from '@/components/ui/confirm-button';
import { FormStatus } from '@/components/ui/field-error';
import { useUnsavedChangesGuard } from '@/hooks/use-unsaved-changes-guard';
import { EVENT_TIME_ZONE } from '@/lib/events';
import type { FileLimits } from '@/lib/files';
import type { EditableLocation, EditorEvent, EditorFile } from '@/lib/types';
import { EventForm } from './event-form';
import { EventItem } from './event-item';

const syncedAt = new Intl.DateTimeFormat('en-US', {
  timeZone: EVENT_TIME_ZONE,
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});

/**
 * A location's events (or the site-wide ones, `locationId` null) for the
 * editor: add, edit, cancel/restore, delete. One form open at a time, inline
 * (the description editor is too big for a dialog on a phone).
 */
export function EventManager({
  locationId,
  events,
  files = [],
  limits,
  now,
  eventbrite = null,
  onDirtyChange,
}: {
  locationId: string | null;
  /** Newest first, as the queries return them. */
  events: EditorEvent[];
  files?: EditorFile[];
  limits?: FileLimits;
  /** Server render time (ISO), so upcoming/past splits the same on hydrate. */
  now: string;
  /** Eventbrite import state (location events whose link is Eventbrite). */
  eventbrite?: EditableLocation['eventbrite'];
  onDirtyChange?: (dirty: boolean) => void;
}) {
  // 'new', an event id, or null.
  const [editing, setEditing] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [status, setStatus] = useState<EventActionState | null>(null);
  const [pending, startTransition] = useTransition();
  useUnsavedChangesGuard(dirty);
  useEffect(() => onDirtyChange?.(dirty), [dirty, onDirtyChange]);

  const close = useCallback(() => {
    setDirty(false);
    setEditing(null);
  }, []);
  const saved = useCallback(
    (message: string) => {
      close();
      setStatus({ status: 'done', message });
    },
    [close],
  );

  function run(action: () => Promise<EventActionState>) {
    startTransition(async () => setStatus(await action()));
  }

  const upcoming = events.filter((e) => e.ends_at >= now).reverse();
  const past = events.filter((e) => e.ends_at < now);

  function form(event?: EditorEvent) {
    return (
      <EventForm
        // Remount per event so the form loads that event's values.
        key={event?.id ?? 'new'}
        locationId={locationId}
        event={event}
        files={files}
        limits={limits}
        onSaved={saved}
        onCancel={close}
        onDirtyChange={setDirty}
      />
    );
  }

  function row(e: EditorEvent, past: boolean) {
    if (e.source !== 'manual') return importedRow(e, past);
    if (editing === e.id)
      return (
        <li key={e.id} className="py-4">
          {form(e)}
        </li>
      );
    return (
      <li key={e.id} className="py-4">
        <EventItem event={e} withYear={past}>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={editing !== null}
              onClick={() => setEditing(e.id)}
            >
              <Pencil aria-hidden />
              Edit
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => run(() => setEventCancelled(e.id, !e.cancelled))}
            >
              {e.cancelled ? <RotateCcw aria-hidden /> : <Ban aria-hidden />}
              {e.cancelled ? 'Restore' : 'Mark cancelled'}
            </Button>
            <ConfirmButton
              title={`Delete “${e.title}”?`}
              description="It disappears from every page. To keep it listed as called off, mark it cancelled instead."
              confirmLabel="Delete"
              disabled={pending}
              onConfirm={() => run(() => deleteEvent(e.id))}
            >
              <Trash2 aria-hidden />
              Delete
            </ConfirmButton>
          </div>
        </EventItem>
      </li>
    );
  }

  // Read-only mirror: no edit/cancel/delete, only keep it off public pages.
  function importedRow(e: EditorEvent, past: boolean) {
    return (
      <li key={e.id} className="py-4">
        <div className={e.hidden ? 'opacity-60' : undefined}>
          <EventItem event={e} withYear={past}>
            <p className="text-sm text-muted-foreground">
              Imported from Eventbrite — change it there.
              {e.hidden && (
                <strong className="font-semibold text-foreground">
                  {' '}
                  Hidden from the public pages.
                </strong>
              )}
            </p>
          </EventItem>
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            onClick={() => run(() => setEventHidden(e.id, !e.hidden))}
          >
            {e.hidden ? <Eye aria-hidden /> : <EyeOff aria-hidden />}
            {e.hidden ? 'Show' : 'Hide'}
          </Button>
        </div>
      </li>
    );
  }

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold">
          {locationId ? 'Events' : 'Citywide events'}
        </h2>
        <p className="text-sm text-muted-foreground">
          {locationId
            ? 'Cleanups, trainings, open days. Shown on this location’s page and on the Events page as soon as you add them (once the location is published).'
            : 'Events not tied to one location. Shown on the Events page as soon as you add them.'}{' '}
          <Link href="/events" className="link">
            See the Events page
          </Link>
        </p>
      </div>

      {locationId && eventbrite && (
        <div className="flex flex-col gap-2 rounded-lg border border-border p-4">
          <p className="text-sm">
            Upcoming events from this location’s Eventbrite page are imported
            automatically (every few hours) and kept in step with Eventbrite.{' '}
            {eventbrite.synced_at
              ? `Last synced ${syncedAt.format(new Date(eventbrite.synced_at))}.`
              : 'Not synced yet.'}
          </p>
          {eventbrite.error && (
            <FormStatus tone="error">{eventbrite.error}</FormStatus>
          )}
          <Button
            type="button"
            variant="outline"
            className="self-start"
            disabled={pending}
            onClick={() => run(() => syncEvents(locationId))}
          >
            <RefreshCw aria-hidden />
            Sync now
          </Button>
        </div>
      )}

      {editing === 'new' ? (
        form()
      ) : (
        <Button
          type="button"
          className="self-start"
          disabled={editing !== null}
          onClick={() => {
            setStatus(null);
            setEditing('new');
          }}
        >
          <Plus aria-hidden />
          Add an event
        </Button>
      )}
      <FormStatus tone={status?.status === 'error' ? 'error' : 'success'}>
        {status?.message}
      </FormStatus>

      <section aria-labelledby="events-upcoming" className="flex flex-col">
        <h3 id="events-upcoming" className="font-semibold">
          Upcoming ({upcoming.length})
        </h3>
        {upcoming.length ? (
          <ul className="flex flex-col divide-y divide-foreground/10">
            {upcoming.map((e) => row(e, false))}
          </ul>
        ) : (
          <p className="py-2 text-sm text-muted-foreground">None.</p>
        )}
      </section>
      {past.length > 0 && (
        <section aria-labelledby="events-past" className="flex flex-col">
          <h3 id="events-past" className="font-semibold">
            Past ({past.length})
          </h3>
          <ul className="flex flex-col divide-y divide-foreground/10">
            {past.map((e) => row(e, true))}
          </ul>
        </section>
      )}
    </div>
  );
}
