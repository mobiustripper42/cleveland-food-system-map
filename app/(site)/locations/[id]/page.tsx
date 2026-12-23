import { Map as MapIcon } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { BackToList } from '@/components/locations/back-to-list';
import EditLink from '@/components/locations/edit-link';
import { StreamedContactForm } from '@/components/contact-form';
import { LocationEventList } from '@/components/events/event-item';
import LocationDetails, {
  ContactList,
  ContentBody,
  detailClasses,
} from '@/components/locations/location-details';
import { LocationTabs } from '@/components/locations/location-tabs';
import PrivateContacts from '@/components/locations/private-contacts';
import { getContactFormProps } from '@/lib/contact-token';
import { CONTENT_SECTIONS } from '@/lib/content-sections';
import {
  getEditAccess,
  getLocationContent,
  getLocationEvents,
  getPrivateContacts,
  getPublishedLocations,
} from '@/lib/db/queries';
import { formatEstablished } from '@/lib/format';
import { hoursJsonLd } from '@/lib/hours';
import { CATEGORY_LABELS } from '@/lib/locations';
import { extractLinks } from '@/lib/rich-text';
import { jsonLdHtml } from '@/lib/json-ld';
import { cn } from '@/lib/utils';

type Params = Promise<{ id: string }>;

// Cached list (~100 rows) — cheaper than a per-id query and shares the tag.
async function getLocation(id: string) {
  return (await getPublishedLocations()).find((l) => l.id === id);
}

export async function generateStaticParams() {
  const ids = (await getPublishedLocations()).map((l) => ({ id: l.id }));
  // Cache Components needs at least one param to validate the route.
  return ids.length ? ids : [{ id: 'none' }];
}

export async function generateMetadata({
  params,
}: {
  params: Params;
}): Promise<Metadata> {
  const location = await getLocation((await params).id);
  if (!location) return {};
  const summary = `${CATEGORY_LABELS[location.category]} ${
    location.address ? `at ${location.address}` : 'in Cleveland'
  }`;
  const about = location.about_text;
  const description = about
    ? `${summary}. ${about.length > 155 ? `${about.slice(0, 152)}…` : about}`
    : summary;
  return {
    title: location.name,
    description,
    alternates: { canonical: `/locations/${location.id}` },
    openGraph: {
      title: location.name,
      description,
      images: location.image_url ? [location.image_url] : undefined,
    },
  };
}

export default async function LocationPage({ params }: { params: Params }) {
  const id = (await params).id;
  const [location, content, events] = await Promise.all([
    getLocation(id),
    getLocationContent(id),
    getLocationEvents(id),
  ]);
  if (!location) notFound();

  const sameAs = extractLinks(location.social_links);
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Place',
    name: location.name,
    description: location.about_text || undefined,
    address: location.address ?? undefined,
    url: location.website ?? undefined,
    openingHoursSpecification: hoursJsonLd(location.schedules),
    foundingDate: location.established ?? undefined,
    sameAs: sameAs.length ? sameAs : undefined,
    image: location.image_url ?? undefined,
    geo:
      location.lat !== null && location.lng !== null
        ? {
            '@type': 'GeoCoordinates',
            latitude: location.lat,
            longitude: location.lng,
          }
        : undefined,
  };

  return (
    <article className="mx-auto w-full max-w-2xl">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLdHtml(jsonLd) }}
      />
      {/* Same row as the edit page's (All locations · View page). */}
      <nav
        aria-label="Location"
        className="flex flex-wrap items-center gap-x-6 gap-y-1 px-4 pt-2 text-sm"
      >
        <BackToList className="link inline-flex min-h-11 items-center" />
        {location.lat !== null && location.lng !== null && (
          <Link
            href={`/?location=${location.id}`}
            className="link inline-flex min-h-11 items-center gap-1.5"
          >
            <MapIcon aria-hidden className="size-4 shrink-0" />
            View on map
          </Link>
        )}
        {/* Not awaited: the prerendered page renders first; Edit streams in
            for editors/owners (read with use()). */}
        <EditLink
          access={getEditAccess()}
          id={location.id}
          icon
          className="inline-flex min-h-11 items-center gap-1.5"
        />
      </nav>
      <LocationDetails
        location={location}
        heading="h1"
        meta={
          <>
            {location.established && (
              <p className={cn(detailClasses.field, 'italic')}>
                Est. {formatEstablished(location.established)}
              </p>
            )}
            {/* Derived from the pin on save; null outside the city. */}
            {location.ward !== null && (
              <p className={detailClasses.field}>
                Cleveland Ward {location.ward}
              </p>
            )}
          </>
        }
        sendMessage={false}
        bodyClassName="px-4 pb-4 pt-3"
      />
      <div className="px-4 pb-8">
        <LocationTabs
          counts={{ events: { n: events.upcoming.length, label: 'upcoming' } }}
          panels={{
            ...Object.fromEntries(
              CONTENT_SECTIONS.flatMap((section) => {
                const html = content?.[section];
                return html
                  ? [[section, <ContentBody key={section} html={html} />]]
                  : [];
              }),
            ),
            // Only when it has events or an events link, like the content
            // sections. A link alone can't be counted: no badge then.
            ...(events.upcoming.length ||
            events.past.length ||
            location.events_url
              ? {
                  events: (
                    <LocationEventList
                      upcoming={events.upcoming}
                      past={events.past}
                      calendarUrl={location.events_url}
                    />
                  ),
                }
              : {}),
            contact: (
              <div className="flex flex-col gap-6">
                {/* No heading: the Contact tab already names it. */}
                {location.contacts.length > 0 && (
                  <ContactList location={location} />
                )}
                {/* Streams in for editors and owners, like Edit above. */}
                <PrivateContacts
                  contacts={getPrivateContacts(location.id)}
                  category={location.category}
                />
                <section aria-labelledby="message-heading">
                  <h2
                    id="message-heading"
                    className="text-base font-semibold text-foreground"
                  >
                    Send a message
                  </h2>
                  <p className="mb-4 mt-1 text-base text-muted-foreground md:text-sm">
                    Your message goes to the people who run this location.
                    They&rsquo;ll see your email address so they can reply.
                  </p>
                  {/* Streams in: the token and defaults are per request. */}
                  <StreamedContactForm
                    props={getContactFormProps()}
                    location={{ id: location.id, name: location.name }}
                  />
                </section>
              </div>
            ),
          }}
        />
      </div>
    </article>
  );
}
