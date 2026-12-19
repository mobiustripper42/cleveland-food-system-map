'use client';

import { Lock } from 'lucide-react';
import { Suspense, use } from 'react';
import { ContactCard } from '@/components/locations/contact-card';
import { contactLabel } from '@/lib/locations';
import type {
  Category,
  PrivateContacts as PrivateContactsPromise,
} from '@/lib/types';

type Props = { contacts: PrivateContactsPromise; category: Category };

function Inner({ contacts, category }: Props) {
  const list = use(contacts);
  if (!list?.length) return null;
  return (
    <section
      className="rounded-md border border-border bg-muted p-4"
      aria-labelledby="private-contacts-heading"
    >
      <h2
        id="private-contacts-heading"
        className="flex items-center gap-1.5 text-base font-semibold text-foreground"
      >
        <Lock aria-hidden className="size-4 shrink-0" />
        Private contact info
      </h2>
      <p className="mb-3 mt-1 text-sm text-muted-foreground">
        Only editors of this location can see this.
      </p>
      <ul className="list-none p-0">
        {list.map((c) => (
          <ContactCard
            key={c.id}
            contact={c}
            label={contactLabel(category, c)}
            note={
              c.listed_as ? `Shown publicly as “${c.listed_as}”` : undefined
            }
          />
        ))}
      </ul>
    </section>
  );
}

/**
 * Contact info the public page leaves out, for editors and this location's
 * owners; nothing for everyone else. Pass getPrivateContacts() unawaited so
 * the prerendered page shows first.
 */
export default function PrivateContacts(props: Props) {
  return (
    <Suspense fallback={null}>
      <Inner {...props} />
    </Suspense>
  );
}
