'use client';

import { Clock } from 'lucide-react';
import { cn } from '@/lib/utils';

/** The "Open today" toggle; sits in the category row, next to Filters. */
export function OpenTodayButton({
  on,
  onChange,
}: {
  on: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={() => onChange(!on)}
      className={cn(
        'inline-flex min-h-11 shrink-0 cursor-pointer touch-manipulation items-center gap-1.5 whitespace-nowrap rounded-full border-2 px-3.5 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
        on
          ? 'border-foreground bg-foreground text-background'
          : 'border-input bg-background hover:bg-muted',
      )}
    >
      <Clock aria-hidden className="size-4" />
      Open today
    </button>
  );
}

/**
 * What "Open today" left out for lack of data, so an empty result doesn't
 * read as "everything is closed". Always mounted: it's a live region.
 */
export function OpenTodayNote({
  on,
  shown,
  unlisted,
}: {
  on: boolean;
  shown: number;
  /** Markets and farms matching the other filters, with no hours listed. */
  unlisted: number;
}) {
  const parts = [
    shown === 0 && 'Nothing here is listed as open today.',
    unlisted > 0 &&
      `${unlisted} ${shown ? 'more ' : ''}${unlisted === 1 ? 'market or farm has' : 'markets and farms have'} no hours listed.`,
  ].filter(Boolean);
  const visible = on && parts.length > 0;
  return (
    <p
      role="status"
      className={
        visible
          ? 'border-b border-border bg-muted px-3 py-2 text-sm'
          : 'sr-only'
      }
    >
      {visible && parts.join(' ')}
    </p>
  );
}
