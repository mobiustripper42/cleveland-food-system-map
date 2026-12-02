'use client';

import { Suspense, use } from 'react';
import { ContactCard } from '@/components/locations/contact-card';
import type { EditorContacts } from '@/lib/types';

// Everything below the rule is editor-only, labelled as such so editors know
// the public doesn't see it. Suspends on the streamed contacts, which are
// null for non-editors.
function Inner({
  contacts,
  locationId,
}: {
  contacts: EditorContacts;
  locationId: string;
}) {
  const byLocation = use(contacts);
  if (byLocation === null) return null;
  const list = byLocation[locationId];
  return (
    <section
      className="mt-4 border-t border-border pt-3"
      aria-labelledby="editor-heading"
    >
      <h3
        id="editor-heading"
        className="text-xs font-semibold uppercase tracking-wide text-muted-foreground"
      >
        Editors only
      </h3>
      <p className="mt-0.5 text-sm text-muted-foreground">
        Not shown to the public.
      </p>
      {list?.length ? (
        <div className="mt-3.5">
          <h4 className="mb-1.5 text-base font-semibold text-foreground md:text-sm">
            All contacts
          </h4>
          <ul className="list-none p-0">
            {list.map((c) => (
              <ContactCard key={c.id} contact={c} />
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

/**
 * Editor-only extras (contacts) for a location — shared by the map panel and
 * /locations/<id>. Pass getEditorContacts() unawaited so cached pages render
 * first; renders nothing for non-editors.
 */
export default function EditorSection(props: {
  contacts: EditorContacts;
  locationId: string;
}) {
  return (
    <Suspense fallback={null}>
      <Inner {...props} />
    </Suspense>
  );
}
