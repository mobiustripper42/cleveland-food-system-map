import { Mail } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { CategoryIcon } from '@/components/locations/category-icon';
import { ContactCard } from '@/components/locations/contact-card';
import { contactHref } from '@/lib/contact';
import {
  CONTENT_SECTION_LABELS,
  CONTENT_SECTIONS,
  type ContentSection,
} from '@/lib/content-sections';
import { directionsUrl, formatSchedule } from '@/lib/format';
import {
  CATEGORY_COLORS,
  CATEGORY_LABELS,
  CATEGORY_ON_COLORS,
  contactLabel,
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

/**
 * Public details for one location. No hooks — renders inside the map's
 * client panel and on the server-rendered /locations/[id] page.
 * `meta` goes under the name; `children` after the content sections and contacts.
 * `contacts`: 'primary' = the primary contact's shared email/phone, no name
 * (map panel); 'all' = every public contact (detail page). Both list only
 * what the location shares. `content`: rendered content sections (About,
 * History; sanitizeContent), detail page only — the map panel leaves them to
 * the full page.
 */
export default function LocationDetails({
  location,
  heading: Heading = 'h2',
  meta,
  children,
  bodyClassName,
  contacts,
  content,
}: {
  location: Location;
  heading?: 'h1' | 'h2';
  contacts?: 'primary' | 'all';
  content?: Partial<Record<ContentSection, string | null>>;
  meta?: ReactNode;
  children?: ReactNode;
  bodyClassName?: string;
}) {
  const directions = directionsUrl(location);
  const SubHeading = Heading === 'h1' ? 'h2' : 'h3';
  const shown =
    contacts === 'all'
      ? location.contacts
      : contacts === 'primary'
        ? // The map shows no names: just how to reach the primary contact.
          location.contacts
            .filter((c) => c.is_primary && (c.email || c.phone))
            .map((c) => ({ ...c, name: null }))
        : [];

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
        <span
          className="mb-2 inline-flex items-center gap-1.5 rounded px-2 py-1 text-xs font-semibold uppercase tracking-wide"
          style={{
            backgroundColor: CATEGORY_COLORS[location.category],
            color: CATEGORY_ON_COLORS[location.category],
          }}
        >
          <CategoryIcon category={location.category} className="size-3.5" />
          {CATEGORY_LABELS[location.category]}
        </span>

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

        {/* Always shown: with no primary contact it goes to the editors. */}
        <p className={detailClasses.field}>
          <Link
            href={contactHref(location.id)}
            className={`${detailClasses.link} gap-1.5`}
          >
            <Mail aria-hidden className="size-4 shrink-0" />
            Send a message
          </Link>
        </p>

        {location.schedules.length > 0 && (
          <ul className="mt-3 list-none p-0" aria-label="Hours">
            {location.schedules.map((s) => (
              <li key={s.id} className={detailClasses.field}>
                {formatSchedule(s)}
              </li>
            ))}
          </ul>
        )}

        {CONTENT_SECTIONS.map((section) => {
          const html = content?.[section];
          if (!html) return null;
          const id = `${section}-${location.id}`;
          return (
            <section key={section} aria-labelledby={id} className="mt-4">
              <SubHeading
                id={id}
                className="mb-1.5 text-base font-semibold text-foreground"
              >
                {CONTENT_SECTION_LABELS[section]}
              </SubHeading>
              <div
                className="rich-text rich-content text-base leading-normal text-foreground [overflow-wrap:anywhere]"
                // Sanitized in lib/db/queries.ts (sanitizeContent).
                dangerouslySetInnerHTML={{ __html: html }}
              />
            </section>
          );
        })}

        {shown.length > 0 && (
          <section aria-labelledby={`contacts-${location.id}`} className="mt-4">
            <SubHeading
              id={`contacts-${location.id}`}
              className={
                contacts === 'all'
                  ? 'mb-1.5 text-base font-semibold text-foreground'
                  : 'sr-only'
              }
            >
              {contacts === 'all' && shown.length > 1 ? 'Contacts' : 'Contact'}
            </SubHeading>
            <ul className="list-none p-0">
              {shown.map((c, i) => (
                <ContactCard
                  key={i}
                  contact={c}
                  label={contactLabel(location.category, c)}
                />
              ))}
            </ul>
          </section>
        )}

        {children}
      </div>
    </>
  );
}
