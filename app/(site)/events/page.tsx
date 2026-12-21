import type { Metadata } from 'next';
import { EventItem } from '@/components/events/event-item';
import { getUpcomingEvents } from '@/lib/db/queries';
import { contentPlainText } from '@/lib/rich-text';
import { formatEventMonth } from '@/lib/format';
import { jsonLdHtml } from '@/lib/json-ld';
import { SITE_URL } from '@/lib/site-url';
import type { PublicEvent } from '@/lib/types';

export const metadata: Metadata = {
  title: 'Events',
  description:
    'Upcoming cleanups, workshops, and trainings at Cleveland community gardens, urban farms, and farmers markets.',
  alternates: { canonical: '/events' },
};

/** Consecutive events by the Cleveland month they start in. */
function byMonth(events: PublicEvent[]) {
  const groups: { month: string; events: PublicEvent[] }[] = [];
  for (const e of events) {
    const month = formatEventMonth(e.starts_at);
    const last = groups.at(-1);
    if (last?.month === month) last.events.push(e);
    else groups.push({ month, events: [e] });
  }
  return groups;
}

function jsonLd(events: PublicEvent[]) {
  return events.map((e) => ({
    '@context': 'https://schema.org',
    '@type': 'Event',
    name: e.title,
    startDate: e.starts_at,
    endDate: e.ends_at,
    description: contentPlainText(e.description) || undefined,
    eventStatus: e.cancelled
      ? 'https://schema.org/EventCancelled'
      : 'https://schema.org/EventScheduled',
    eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
    location: e.location
      ? {
          '@type': 'Place',
          name: e.location.name,
          url: `${SITE_URL}/locations/${e.location.id}`,
        }
      : { '@type': 'Place', name: 'Cleveland, OH' },
  }));
}

// Prerendered from the cached list; event saves expire it (EVENTS_TAG), and
// it revalidates hourly so ended events drop off.
export default async function EventsPage() {
  const events = await getUpcomingEvents();
  const groups = byMonth(events);

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 pb-10 pt-4">
      {events.length > 0 && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: jsonLdHtml(jsonLd(events)) }}
        />
      )}
      <div className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold">Events</h1>
        <p className="text-base text-muted-foreground md:text-sm">
          What’s coming up at gardens, farms, and markets around Cleveland.
        </p>
      </div>
      {groups.length === 0 ? (
        <p className="text-base">
          No upcoming events right now. Check back soon.
        </p>
      ) : (
        groups.map((g) => (
          <section
            key={g.month}
            aria-labelledby={`month-${g.month}`}
            className="flex flex-col"
          >
            <h2
              id={`month-${g.month}`}
              className="border-b border-foreground/10 pb-2 text-base font-semibold"
            >
              {g.month}
            </h2>
            <ul className="flex flex-col divide-y divide-foreground/10">
              {g.events.map((e) => (
                <li key={e.id} className="py-4">
                  <EventItem event={e} showLocation />
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}
