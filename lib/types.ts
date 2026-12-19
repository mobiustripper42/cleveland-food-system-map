import type { locationCategory } from '@/lib/db/schema';
import type {
  getEditAccess,
  getLocationForEdit,
  getPrivateContacts,
  getPublishedLocations,
} from '@/lib/db/queries';

export type Category = (typeof locationCategory.enumValues)[number];

/** A location as the public map receives it (see getPublishedLocations). */
export type Location = Awaited<
  ReturnType<typeof getPublishedLocations>
>[number];
export type MarketSchedule = Location['schedules'][number];
/** A contact as the public sees it: only the values the location shares. */
export type PublicContact = Location['contacts'][number];
export type NewLocation = Omit<Location, 'id'>;

/** Resolves to null for anyone who can't edit the location. */
export type PrivateContacts = ReturnType<typeof getPrivateContacts>;

/** Resolves to 'all' for editors, else the ids of locations the user owns. */
export type EditAccess = ReturnType<typeof getEditAccess>;

export type EditableLocation = NonNullable<
  Awaited<ReturnType<typeof getLocationForEdit>>
>;
export type LocationPerson = EditableLocation['people'][number];
/** One file in a location's library, as the editor UI receives it. */
export type EditorFile = EditableLocation['files'][number];
