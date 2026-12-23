import { Mail } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { CategoryIcon } from '@/components/locations/category-icon';
import { ContactCard } from '@/components/locations/contact-card';
import { OpenStatus } from '@/components/locations/open-status';
import { PlotsBadge } from '@/components/locations/plots-badge';
import { ProgramBadges } from '@/components/locations/program-badges';
import { SproutBadge } from '@/components/locations/sprout-badge';
import { contactHref } from '@/lib/contact';
import { directionsUrl, formatEstablished, formatSchedule } from '@/lib/format';
import {
  CATEGORY_COLORS,
  CATEGORY_LABELS,
  CATEGORY_ON_COLORS,
  contactLabel,
  PAYMENT_PROGRAMS,
} from '@/lib/locations';
import type { Location } from '@/lib/types';
import { cn } from '@/lib/utils';

/**
 * Shared with the panel's own extras (distance, contacts, edit link).
 * 16px on mobile (readable, no iOS zoom), 14px from md up.
 */
export const detailClasses = {
  field: 'my-1 text-base leading-normal text-muted-foreground md:text-sm',
  /** A standalone link on its own line: 44px tall on touch screens. */
  link: 'link inline-flex min-h-11 items-center md:min-h-8',
};

/** Public contacts of a location, as listed by its `location_contacts`. */
export function ContactList({
  location,
  contacts = location.contacts,
}: {
  location: Location;
  contacts?: Location['contacts'];
}) {
  return (
    <ul className="list-none p-0">
      {contacts.map((c, i) => (
        <ContactCard
          key={i}
          contact={c}
          label={contactLabel(location.category, c)}
        />
      ))}
    </ul>
  );
}

/** One rendered content section (About, History; sanitizeContent). */
export function ContentBody({ html }: { html: string }) {
  return (
    <div
      className="rich-text rich-content text-base leading-normal text-foreground [overflow-wrap:anywhere]"
      // Sanitized in lib/db/queries.ts (sanitizeContent).
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

/**
 * Public details for one location. No hooks — renders inside the map's
 * client panel and on the server-rendered /locations/[id] page (which puts
 * content sections and contacts in tabs below it).
 * `meta` goes under the name; `children` at the end.
 * `contacts="primary"`: what the primary contact shares (map panel). `sendMessage`: the link to the contact form (the detail page
 * has its own Contact tab).
 */
export default function LocationDetails({
  location,
  heading: Heading = 'h2',
  meta,
  children,
  bodyClassName,
  contacts,
  sendMessage = true,
}: {
  location: Location;
  heading?: 'h1' | 'h2';
  contacts?: 'primary';
  sendMessage?: boolean;
  meta?: ReactNode;
  children?: ReactNode;
  bodyClassName?: string;
}) {
  const directions = directionsUrl(location);
  const SubHeading = Heading === 'h1' ? 'h2' : 'h3';
  const shown =
    contacts === 'primary' ? location.contacts.filter((c) => c.is_primary) : [];

  return (
    <>
      {location.image_url && (
        // Decorative here: the name heading follows. Fixed aspect box so
        // the text doesn't jump when the image loads.
        <img
          src={location.image_url}
          alt=""
          loading="lazy"
          decoding="async"
          className="block aspect-[16/9] max-h-[200px] w-full bg-muted object-cover"
        />
      )}

      <div className={cn('px-4 pb-5 pt-3.5', bodyClassName)}>
        <div className="mb-2 flex flex-wrap items-center gap-2 pr-12">
          <span
            className="inline-flex items-center gap-1.5 rounded px-2 py-1 text-xs font-semibold uppercase tracking-wide"
            style={{
              backgroundColor: CATEGORY_COLORS[location.category],
              color: CATEGORY_ON_COLORS[location.category],
            }}
          >
            <CategoryIcon category={location.category} className="size-3.5" />
            {CATEGORY_LABELS[location.category]}
          </span>
          <SproutBadge location={location} className="py-1" />
          <PlotsBadge location={location} className="py-1" />
          <ProgramBadges location={location} className="py-1" />
        </div>

        {/* pr-12: clear of the panel's close button. */}
        <Heading className="mb-2 pr-12 text-lg font-semibold leading-snug text-foreground">
          {location.name}
        </Heading>

        {meta}

        {directions && (
          <p className={detailClasses.field}>
            <a
              href={directions}
              target="_blank"
              rel="noopener noreferrer"
              className={detailClasses.link}
            >
              {location.address ?? 'Get directions'}
            </a>
          </p>
        )}

        <OpenStatus location={location} className="my-1 text-base md:text-sm" />
        {location.schedules.length > 0 && (
          <ul className="mb-2 list-none p-0" aria-label="Hours">
            {location.schedules.map((s) => (
              <li key={s.id} className={detailClasses.field}>
                {formatSchedule(s)}
              </li>
            ))}
          </ul>
        )}

        {location.programs_verified_on && (
          <div className={detailClasses.field}>
            {location.payment_programs.includes('produce_perks') && (
              <p>
                {PAYMENT_PROGRAMS.produce_perks.label}:{' '}
                {PAYMENT_PROGRAMS.produce_perks.help}
              </p>
            )}
            <p>
              Benefits confirmed{' '}
              {/* Month and year: a partial date, like `established`. */}
              {formatEstablished(location.programs_verified_on.slice(0, 7))}
            </p>
          </div>
        )}

        {location.website && (
          <p className={detailClasses.field}>
            <a
              href={location.website}
              target="_blank"
              rel="noopener noreferrer"
              className={detailClasses.link}
            >
              Website
            </a>
          </p>
        )}

        {location.social_links && (
          <section aria-labelledby={`social-${location.id}`}>
            <SubHeading id={`social-${location.id}`} className="sr-only">
              Social media
            </SubHeading>
            <div
              className={cn(
                detailClasses.field,
                'rich-text [overflow-wrap:anywhere]',
                // Links usually sit on their own line: give them the touch target.
                '[&_a]:inline-flex [&_a]:min-h-11 [&_a]:items-center md:[&_a]:min-h-8',
              )}
              // Sanitized in lib/db/queries.ts (lib/rich-text.ts 'location').
              dangerouslySetInnerHTML={{ __html: location.social_links }}
            />
          </section>
        )}

        {/* With no primary contact it goes to the editors. */}
        {sendMessage && (
          <p className={detailClasses.field}>
            <Link
              href={contactHref(location.id)}
              className={`${detailClasses.link} gap-1.5`}
            >
              <Mail aria-hidden className="size-4 shrink-0" />
              Send a message
            </Link>
          </p>
        )}

        {shown.length > 0 && (
          <section aria-labelledby={`contacts-${location.id}`} className="mt-4">
            <SubHeading id={`contacts-${location.id}`} className="sr-only">
              Contact
            </SubHeading>
            <ContactList location={location} contacts={shown} />
          </section>
        )}

        {children}
      </div>
    </>
  );
}
