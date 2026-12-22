import { CalendarDays, CircleSlash, ExternalLink, Globe } from 'lucide-react';
import Link from 'next/link';
import { CategoryIcon } from '@/components/locations/category-icon';
import { ContentBody } from '@/components/locations/location-details';
import { formatEventWhen } from '@/lib/format';
import type { PublicEvent } from '@/lib/types';
import { cn } from '@/lib/utils';

/** The fields EventItem shows: public events, or the editor's (no location). */
export type EventItemData = Pick<
  PublicEvent,
  'id' | 'title' | 'description' | 'starts_at' | 'ends_at' | 'cancelled'
> &
  Partial<Pick<PublicEvent, 'source' | 'external_url'>> & {
    location?: PublicEvent['location'];
  };

/**
 * One event: title, when, where (with `showLocation`), cancelled flag, and
 * description. No hooks — renders on /events, the location page's Events tab,
 * and in the editor's list.
 */
export function EventItem({
  event,
  showLocation = false,
  withYear = false,
  heading: Heading = 'h3',
  children,
}: {
  event: EventItemData;
  /** Name the location (or "Citywide" for site-wide events). */
  showLocation?: boolean;
  withYear?: boolean;
  heading?: 'h2' | 'h3' | 'h4';
  /** Actions, after the details (editor). */
  children?: React.ReactNode;
}) {
  return (
    <article
      aria-labelledby={`event-${event.id}`}
      className="flex flex-col gap-2"
    >
      <div className="flex flex-col gap-1">
        <Heading
          id={`event-${event.id}`}
          className={cn(
            'text-lg font-semibold leading-snug [overflow-wrap:anywhere]',
            event.cancelled && 'text-muted-foreground line-through',
          )}
        >
          {event.title}
        </Heading>
        {event.cancelled && (
          // Text + icon, not just the strikethrough.
          <p className="inline-flex items-center gap-1.5 self-start rounded-full border border-foreground px-2 py-0.5 text-sm font-semibold">
            <CircleSlash aria-hidden className="size-4 shrink-0" />
            Cancelled
          </p>
        )}
        <p className="flex items-start gap-1.5 text-base md:text-sm">
          <CalendarDays aria-hidden className="mt-0.5 size-4 shrink-0" />
          <time dateTime={event.starts_at}>
            {formatEventWhen(event.starts_at, event.ends_at, withYear)}
          </time>
        </p>
        {showLocation && (
          <p className="flex items-start gap-1.5 text-base md:text-sm">
            {event.location ? (
              <>
                <CategoryIcon
                  category={event.location.category}
                  className="mt-0.5 size-4"
                />
                <Link
                  href={`/locations/${event.location.id}#events`}
                  className="link [overflow-wrap:anywhere]"
                >
                  {event.location.name}
                </Link>
              </>
            ) : (
              <>
                <Globe aria-hidden className="mt-0.5 size-4 shrink-0" />
                Citywide
              </>
            )}
          </p>
        )}
      </div>
      {event.description && <ContentBody html={event.description} />}
      {event.source === 'eventbrite' && event.external_url && (
        <a
          href={event.external_url}
          target="_blank"
          rel="noopener noreferrer"
          className="link inline-flex min-h-11 items-center gap-1.5 self-start text-base md:text-sm"
        >
          Details and tickets on Eventbrite
          <ExternalLink aria-hidden className="size-4 shrink-0" />
          <span className="sr-only">(opens in a new tab)</span>
        </a>
      )}
      {children}
    </article>
  );
}

/** Upcoming events, then the past ones collapsed: the location page's Events tab. */
export function LocationEventList({
  upcoming,
  past,
  calendarUrl,
}: {
  upcoming: EventItemData[];
  past: EventItemData[];
  /** The location's own events calendar (locations.events_url). */
  calendarUrl?: string | null;
}) {
  return (
    <div className="flex flex-col gap-6">
      {calendarUrl && <CalendarLink url={calendarUrl} />}
      {upcoming.length > 0 ? (
        <ul className="flex flex-col divide-y divide-foreground/10">
          {upcoming.map((e) => (
            <li key={e.id} className="py-4 first:pt-0">
              <EventItem event={e} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-base text-muted-foreground md:text-sm">
          No upcoming events.
        </p>
      )}
      {past.length > 0 && (
        <details className="group">
          <summary className="link inline-flex min-h-11 cursor-pointer items-center">
            Past events ({past.length})
          </summary>
          <ul className="mt-2 flex flex-col divide-y divide-foreground/10">
            {past.map((e) => (
              <li key={e.id} className="py-4">
                <EventItem event={e} withYear />
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

/** "More events: eventbrite.com" — the location's external calendar. */
function CalendarLink({ url }: { url: string }) {
  let host = url;
  try {
    host = new URL(url).hostname.replace(/^www\./, '');
  } catch {}
  return (
    <p className="text-base md:text-sm">
      More events:{' '}
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className="link inline-flex min-h-11 items-center gap-1.5 [overflow-wrap:anywhere]"
      >
        {host}
        <ExternalLink aria-hidden className="size-4 shrink-0" />
        <span className="sr-only">(opens in a new tab)</span>
      </a>
    </p>
  );
}
