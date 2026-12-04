import { Map as MapIcon } from 'lucide-react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { BackToList } from '@/components/locations/back-to-list';
import EditLink from '@/components/locations/edit-link';
import EditorSection from '@/components/locations/editor-section';
import LocationDetails from '@/components/locations/location-details';
import {
  getEditAccess,
  getEditorContacts,
  getLocationContent,
  getPublishedLocations,
} from '@/lib/db/queries';
import { CATEGORY_LABELS } from '@/lib/locations';
import { extractLinks } from '@/lib/rich-text';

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
  const [location, content] = await Promise.all([
    getLocation(id),
    getLocationContent(id),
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
        // `<` escaped so About text can't close the script tag.
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(jsonLd).replace(/</g, '\u003c'),
        }}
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
        contacts="all"
        content={content ?? undefined}
        bodyClassName="px-4 pb-8 pt-3"
      >
        {/* Streams in for editors/owners, like Edit above. */}
        <EditorSection
          contacts={getEditorContacts()}
          locationId={location.id}
        />
      </LocationDetails>
    </article>
  );
}
