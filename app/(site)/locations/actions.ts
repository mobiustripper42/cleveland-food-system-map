'use server';

import { eq } from 'drizzle-orm';
import { refresh, updateTag } from 'next/cache';
import { type AddressParts, STATE_PATTERN, ZIP_PATTERN } from '@/lib/address';
import { asUser } from '@/lib/db';
import { pgCode } from '@/lib/db/errors';
import { canEditLocation, isEditor, LOCATIONS_TAG } from '@/lib/db/queries';
import { locations } from '@/lib/db/schema';
import { geocodeAddress, outsideCleveland } from '@/lib/geocode';
import {
  LOCATION_LIMITS,
  type LocationField,
  type LocationInput,
  parseLocationForm,
} from '@/lib/locations';
import { sanitizeRichTextOrNull } from '@/lib/rich-text';
import { getSession } from '@/lib/session';
import { wardFor } from '@/lib/wards';

export type CreateLocationState =
  | { status: 'idle' }
  | {
      status: 'saved';
      id: string;
      name: string;
      published: boolean;
      /** Set when coordinates were left blank and looked up on save. */
      geocoded: 'found' | 'not-found' | null;
    }
  | {
      status: 'error';
      message: string;
      errors?: Partial<Record<LocationField, string>>;
    };

type ErrorState = Extract<CreateLocationState, { status: 'error' }>;

/** Maps trigger denials and the name+coords unique key; rethrows the rest. */
function writeError(err: unknown): ErrorState {
  const { code, constraint } = pgCode(err);
  if (code === '42501') return { status: 'error', message: 'Not allowed.' };
  if (code === '23505' && constraint === 'locations_name_lat_lng_key') {
    return {
      status: 'error',
      message:
        'A location with this name and coordinates already exists — if it was archived, restore it from the list instead.',
      errors: { name: 'Already used at these coordinates.' },
    };
  }
  throw err;
}

/**
 * Blank coordinates + an address → try to pin it, never block the save.
 * Mutates `values`. Callers must have checked edit access (geocoder gate).
 */
async function fillCoordinates(
  values: Pick<LocationInput, 'lat' | 'lng' | keyof AddressParts>,
): Promise<'found' | 'not-found' | null> {
  if (values.lat != null || !values.street) return null;
  // parseLocationForm sets every address field (null when blank).
  const match = await geocodeAddress(values as AddressParts).catch(() => null);
  if (!match) return 'not-found';
  values.lat = match.lat;
  values.lng = match.lng;
  return 'found';
}

/** Editor HTML → sanitized, or null when it has no visible text. */
function cleanSocialLinks(html: string | null | undefined) {
  return sanitizeRichTextOrNull(html, 'location');
}

export async function createLocation(
  _prev: CreateLocationState,
  formData: FormData,
): Promise<CreateLocationState> {
  const session = await getSession();
  if (!session) return { status: 'error', message: 'Sign in again.' };

  // The only gate (no RLS); up front so non-editors can't use the geocoder.
  if (!(await isEditor())) return { status: 'error', message: 'Not allowed.' };

  const parsed = parseLocationForm(formData);
  if (!parsed.ok) {
    return {
      status: 'error',
      message: 'Fix the highlighted fields.',
      errors: parsed.errors,
    };
  }

  const values = {
    ...parsed.values,
    social_links: cleanSocialLinks(parsed.values.social_links),
  };
  const geocoded = await fillCoordinates(values);
  const ward = wardFor(values.lat, values.lng);

  try {
    const [row] = await asUser(session.user.id, (tx) =>
      tx
        .insert(locations)
        .values({ ...values, ward })
        .returning({ id: locations.id }),
    );
    const published = values.status === 'published';
    if (published) updateTag(LOCATIONS_TAG);
    return {
      status: 'saved',
      id: row!.id,
      name: values.name,
      published,
      geocoded,
    };
  } catch (err) {
    return writeError(err);
  }
}

export type FindCoordinatesResult =
  | {
      status: 'found';
      lat: number;
      lng: number;
      matched: string;
      outside: boolean;
    }
  | { status: 'error'; message: string };

/** Looks up coordinates for the address typed into the location form. */
export async function findCoordinates(
  address: AddressParts,
  /** Lets an owner (non-editor) look up their own location's address. */
  locationId?: string,
): Promise<FindCoordinatesResult> {
  if (!(await getSession())) {
    return { status: 'error', message: 'Sign in again.' };
  }
  const allowed =
    typeof locationId === 'string'
      ? await canEditLocation(locationId)
      : await isEditor();
  if (!allowed) return { status: 'error', message: 'Not allowed.' };

  const clean = (v: unknown, max: number) =>
    typeof v === 'string' ? v.trim().slice(0, max) || null : null;
  const parts: AddressParts = {
    street: clean(address?.street, LOCATION_LIMITS.street),
    city: clean(address?.city, LOCATION_LIMITS.city),
    state: clean(address?.state, 2)?.toUpperCase() ?? null,
    zip: clean(address?.zip, 10),
  };
  if (!parts.street)
    return { status: 'error', message: 'Enter a street first.' };
  if (parts.state && !STATE_PATTERN.test(parts.state)) parts.state = null;
  if (parts.zip && !ZIP_PATTERN.test(parts.zip)) parts.zip = null;

  try {
    const match = await geocodeAddress(parts);
    if (!match) {
      return {
        status: 'error',
        message:
          'No match for that address. Check the street, or enter coordinates by hand.',
      };
    }
    return {
      status: 'found',
      ...match,
      outside: outsideCleveland(match.lat, match.lng),
    };
  } catch {
    return {
      status: 'error',
      message: 'The address lookup service is unavailable. Try again later.',
    };
  }
}

export type UpdateLocationState =
  | { status: 'idle' }
  | { status: 'saved'; name: string; geocoded: 'found' | 'not-found' | null }
  | ErrorState;

/** Edit form submit; bind the location id. Editors or that location's owners. */
export async function updateLocation(
  id: string,
  _prev: UpdateLocationState,
  formData: FormData,
): Promise<UpdateLocationState> {
  const session = await getSession();
  if (!session) return { status: 'error', message: 'Sign in again.' };
  // The only gate (no RLS); up front so it also gates the geocoder.
  if (typeof id !== 'string' || !(await canEditLocation(id))) {
    return { status: 'error', message: 'Not allowed.' };
  }

  const parsed = parseLocationForm(formData);
  if (!parsed.ok) {
    return {
      status: 'error',
      message: 'Fix the highlighted fields.',
      errors: parsed.errors,
    };
  }

  // Owners get no status or sprout field (they'd parse as defaults), so
  // leave both alone for them — except sprout is cleared when the location
  // leaves `garden` (gardens only). The *_editor_only triggers reject any
  // other change regardless.
  const { status, sprout, ...parsedContent } = parsed.values;
  const content = {
    ...parsedContent,
    social_links: cleanSocialLinks(parsedContent.social_links),
  };
  const values: Omit<LocationInput, 'status' | 'sprout'> &
    Partial<LocationInput> = (await isEditor())
    ? { ...content, status, sprout }
    : content.category === 'garden'
      ? content
      : { ...content, sprout: false };
  const geocoded = await fillCoordinates(values);
  // Derived, never typed: follows the (possibly just geocoded) coordinates.
  const ward = wardFor(values.lat, values.lng);

  try {
    const updated = await asUser(session.user.id, (tx) =>
      tx
        .update(locations)
        .set({ ...values, ward })
        .where(eq(locations.id, id))
        .returning({ id: locations.id }),
    );
    if (!updated.length) return { status: 'error', message: 'Not allowed.' };
  } catch (err) {
    return writeError(err);
  }

  // Also covers publish/unpublish; cheap at this size. refresh() re-renders
  // the edit page so the form shows what was stored (geocoded coords etc.).
  updateTag(LOCATIONS_TAG);
  refresh();
  return { status: 'saved', name: values.name, geocoded };
}
