'use client';

import { PeopleTable, personLabel } from '@/components/locations/people-table';
import { AddPersonButton } from '@/components/locations/person-dialog';
import type { Category, LocationPerson } from '@/lib/types';

/**
 * Contacts and owners for one location as a single list of people. Editors
 * see both roles; a location's owners see and manage its contacts only.
 */
export function LocationPeople({
  locationId,
  category,
  people,
  editor,
}: {
  locationId: string;
  category: Category;
  people: LocationPerson[];
  editor: boolean;
}) {
  const primary = people.find((p) => p.contact?.listing.is_primary);
  return (
    <section aria-labelledby="people-heading" className="flex flex-col gap-4">
      <div>
        <h2
          id="people-heading"
          tabIndex={-1}
          className="text-lg font-semibold focus:outline-none"
        >
          {editor ? 'People' : 'Contacts'}
        </h2>
        <p className="text-sm text-muted-foreground">
          Contacts are private unless you choose what to show — use Edit on each
          one. The primary contact appears on the map.
          {editor &&
            ' Editors may change this location’s details but not publish, unpublish, or archive it.'}
        </p>
      </div>

      <AddPersonButton
        locationId={locationId}
        category={category}
        editor={editor}
        otherPrimary={primary ? personLabel(primary) : null}
      />

      {people.length > 0 ? (
        <PeopleTable
          locationId={locationId}
          category={category}
          people={people}
          editor={editor}
        />
      ) : (
        <p className="text-sm text-muted-foreground">No one yet.</p>
      )}
    </section>
  );
}
