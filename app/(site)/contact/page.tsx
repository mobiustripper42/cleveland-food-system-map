import type { Metadata } from 'next';
import Link from 'next/link';
import { connection } from 'next/server';
import { Suspense } from 'react';
import { mintFormToken } from '@/lib/contact-token';
import { getPublishedLocations } from '@/lib/db/queries';
import { getSession } from '@/lib/session';
import { ContactForm } from './contact-form';

export const metadata: Metadata = {
  title: 'Contact',
  description:
    'Send a message to the Cleveland Food System Map team or to a community garden, urban farm, or market.',
  // ?location= variants are the same page aimed at someone else.
  alternates: { canonical: '/contact' },
};

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default function ContactPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  return (
    <div className="mx-auto w-full max-w-2xl px-4 pb-10">
      {/* searchParams, the session and the token are per request. */}
      <Suspense
        fallback={<p className="py-8 text-muted-foreground">Loading…</p>}
      >
        <Contact searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function Contact({ searchParams }: { searchParams: SearchParams }) {
  await connection(); // The token's timestamp must be the render time.
  const { location: param } = await searchParams;
  const id = typeof param === 'string' ? param : undefined;
  const [locations, session] = await Promise.all([
    getPublishedLocations(),
    getSession(),
  ]);
  // An unknown or unpublished id falls back to the general form.
  const location = id ? locations.find((l) => l.id === id) : undefined;

  return (
    <>
      <nav aria-label="Breadcrumb" className="pt-2 text-sm">
        <Link
          href={location ? `/locations/${location.id}` : '/'}
          className="link inline-flex min-h-11 items-center"
        >
          ← Back to {location ? location.name : 'the map'}
        </Link>
      </nav>
      <h1 className="mt-2 text-xl font-semibold leading-snug">
        {location ? `Contact ${location.name}` : 'Contact us'}
      </h1>
      <p className="mb-5 mt-1 text-base text-muted-foreground md:text-sm">
        {location
          ? 'Your message goes to the people who run this location.'
          : 'Your message goes to the Cleveland Food System Map editors.'}{' '}
        They&rsquo;ll see your email address so they can reply.
      </p>
      <ContactForm
        token={mintFormToken()}
        location={location && { id: location.id, name: location.name }}
        defaultName={session?.user.name ?? ''}
        defaultEmail={session?.user.email ?? ''}
      />
    </>
  );
}
