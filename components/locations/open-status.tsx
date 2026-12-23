'use client';

import { CircleCheck, Clock } from 'lucide-react';
import { useClevelandNow } from '@/hooks/use-cleveland-now';
import { formatDate, formatTime, WEEKDAYS } from '@/lib/format';
import { type HoursStatus, hoursStatus } from '@/lib/hours';
import type { Location } from '@/lib/types';
import { cn } from '@/lib/utils';

function label(s: HoursStatus): string {
  switch (s.kind) {
    case 'unknown':
      return 'Hours not listed';
    case 'open-now':
      return `Open now · until ${formatTime(s.closes)}`;
    case 'later-today':
      return `Opens today at ${formatTime(s.opens)}`;
    case 'closed-today': {
      if (!s.next) return 'Closed now';
      const day =
        s.next.inDays === 1
          ? 'tomorrow'
          : `${s.next.inDays === 7 ? 'next ' : ''}${WEEKDAYS[s.next.weekday]}`;
      return `Closed now · opens ${day} at ${formatTime(s.next.opens)}`;
    }
    case 'out-of-season':
      return `Out of season · starts ${formatDate(s.starts)}`;
    // Not "closed": next season's dates just aren't in yet.
    case 'season-ended':
      return `Listed season ended ${formatDate(s.ended)}, ${s.ended.slice(0, 4)}`;
  }
}

/**
 * Whether a location is open, by its listed hours, in Cleveland time. With no
 * hours, markets and farms say so and gardens show nothing: unknown is never
 * "closed". Computed in the browser; holds its line until then.
 */
export function OpenStatus({
  location,
  className,
}: {
  location: Pick<Location, 'category' | 'schedules'>;
  className?: string;
}) {
  const now = useClevelandNow();
  const { category, schedules } = location;
  if (!schedules.length && category === 'garden') return null;

  // Unknown doesn't depend on the clock, so it's in the prerendered HTML.
  const status: HoursStatus | null = !schedules.length
    ? { kind: 'unknown' }
    : now && hoursStatus(schedules, now);
  const open = status?.kind === 'open-now';
  const Icon = open ? CircleCheck : Clock;
  return (
    <p
      className={cn(
        'flex min-h-5 items-start gap-1.5 text-sm text-muted-foreground',
        (open || status?.kind === 'later-today') &&
          'font-semibold text-foreground',
        className,
      )}
    >
      {status && (
        <>
          <Icon aria-hidden className="mt-0.5 size-4 shrink-0" />
          {label(status)}
        </>
      )}
    </p>
  );
}
