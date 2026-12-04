import type { Metadata } from 'next';
import Link from 'next/link';
import { permanentRedirect } from 'next/navigation';
import { Suspense } from 'react';
import { ContactForm } from '@/components/contact-form';
import { contactHref } from '@/lib/contact';
import { getContactFormProps } from '@/lib/contact-token';
import { getPublishedLocations } from '@/lib/db/queries';

export const metadata: Metadata = {
  title: 'Contact',
  description: 'Send a message to the Cleveland Food System Map team.',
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
  const { location: param } = await searchParams;
  // Old links: a location's form now lives on its page's Contact tab. An
  // unknown or unpublished id falls back to the general form.
  if (typeof param === 'string') {
    const location = (await getPublishedLocations()).find(
      (l) => l.id === param,
    );
    if (location) permanentRedirect(contactHref(location.id));
  }
  const props = await getContactFormProps();

  return (
    <>
      <nav aria-label="Breadcrumb" className="pt-2 text-sm">
        <Link href="/" className="link inline-flex min-h-11 items-center">
          ← Back to the map
        </Link>
      </nav>
      <h1 className="mt-2 text-xl font-semibold leading-snug">Contact us</h1>
      <p className="mb-5 mt-1 text-base text-muted-foreground md:text-sm">
        Your message goes to the Cleveland Food System Map editors.
        They&rsquo;ll see your email address so they can reply.
      </p>
      <ContactForm {...props} />
    </>
  );
}
