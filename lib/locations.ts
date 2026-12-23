/**
 * Location form rules, shared by the admin form (client) and its server
 * action. Mirrors the DB checks on `locations` so editors get field errors
 * instead of constraint violations. Type-only schema imports keep Drizzle out
 * of the client bundle.
 */
import type {
  contactRole,
  locations,
  locationStatus,
  paymentPrograms,
  plotAvailability,
} from '@/lib/db/schema';
import type { Category } from '@/lib/types';
import { STATE_PATTERN, ZIP_PATTERN } from './address';
import { clevelandDay } from './events';

export type LocationStatus = (typeof locationStatus.enumValues)[number];

export const CATEGORY_LABELS: Record<Category, string> = {
  garden: 'Community Garden',
  farm: 'Urban Farm',
  market: 'Farmers Market / Farm Stand',
};

/**
 * Pin/accent color per category (see CLAUDE.md design rules). No red: farm
 * is amber, picked to stay apart from garden green under protan/deutan
 * simulation by lightness. Color is never the only cue: pair it with
 * `CategoryIcon` (components/locations/category-icon) and the label.
 */
export const CATEGORY_COLORS: Record<Category, string> = {
  garden: '#3a7d44',
  farm: '#d97706',
  market: '#7b2d8b',
};

/** Text on a CATEGORY_COLORS fill, ≥4.5:1 (white on amber fails). */
export const CATEGORY_ON_COLORS: Record<Category, string> = {
  garden: '#ffffff',
  farm: '#171717',
  market: '#ffffff',
};

/** Editor-only flag on community gardens (`locations.sprout`). */
export const SPROUT_LABEL = 'Sprout program';

export type PlotAvailability = (typeof plotAvailability.enumValues)[number];

/** Community gardens only (`locations.plots`); null = not specified. */
export const PLOT_LABELS: Record<PlotAvailability, string> = {
  yes: 'Yes',
  no: 'No',
  waitlist: 'Waitlist',
};

/** The public tag for each answer (PlotsBadge). */
export const PLOT_BADGE_LABELS: Record<PlotAvailability, string> = {
  yes: 'Plots available',
  no: 'No plots available',
  waitlist: 'Plot waitlist',
};

export type PaymentProgram = (typeof paymentPrograms)[number];

/**
 * Benefit programs, in display order. Markets and farms only
 * (`locations.payment_programs`). The one place their names live. No amounts:
 * the match and its cap change by season.
 */
export const PAYMENT_PROGRAMS: Record<
  PaymentProgram,
  { label: string; help: string }
> = {
  snap: {
    label: 'SNAP / EBT',
    help: 'Takes Ohio Direction / EBT cards.',
  },
  produce_perks: {
    label: 'Produce Perks',
    help: 'Extra money for fruits and vegetables when you pay with SNAP.',
  },
  wic: {
    label: 'WIC',
    help: 'Takes WIC farmers market benefits.',
  },
  senior_fmnp: {
    label: 'Senior vouchers',
    help: 'Takes Senior Farmers’ Market Nutrition Program benefits.',
  },
};

export const PAYMENT_PROGRAM_KEYS = Object.keys(
  PAYMENT_PROGRAMS,
) as PaymentProgram[];

/** Gardens don't sell. */
export const takesPrograms = (category: string) =>
  category === 'market' || category === 'farm';

export const CATEGORIES = Object.keys(CATEGORY_LABELS) as Category[];

export type ContactRole = (typeof contactRole.enumValues)[number];

/** In rank order. Gardens only for now; other categories just use primary. */
export const CONTACT_ROLE_LABELS: Record<ContactRole, string> = {
  leader: 'Garden Leader',
  co_leader: 'Co-Leader',
  volunteer: 'Volunteer',
  member: 'Member',
};
const CONTACT_ROLES = Object.keys(CONTACT_ROLE_LABELS) as ContactRole[];

/** Roles a location of this category offers ([] = no role picker). */
export const roleOptions = (category: Category): ContactRole[] =>
  category === 'garden' ? CONTACT_ROLES : [];

export const isContactRole = (v: string): v is ContactRole =>
  isKey(CONTACT_ROLE_LABELS, v);

/** The role if this category uses it (a leftover from a category change isn't shown). */
export const effectiveRole = (
  category: Category,
  role: ContactRole | null,
): ContactRole | null =>
  role && roleOptions(category).includes(role) ? role : null;

type Listing = { is_primary: boolean; role: ContactRole | null };

/** Heading for a contact on a location: its role, else primary/other. */
export function contactLabel(category: Category, c: Listing): string {
  const role = effectiveRole(category, c.role);
  if (role) return CONTACT_ROLE_LABELS[role];
  return c.is_primary ? 'Primary contact' : 'Contact';
}

/** Sort key: primary first, then role order, then no role. */
export function contactRank(category: Category, c: Listing): number {
  const role = effectiveRole(category, c.role);
  return (c.is_primary ? 0 : 10) + (role ? CONTACT_ROLES.indexOf(role) : 5);
}

/** Max length of a contact's public "show as" name. */
export const PUBLIC_NAME_MAX = 200;

export const STATUS_LABELS: Record<LocationStatus, string> = {
  draft: 'Draft — hidden from the map',
  published: 'Published — on the map',
  archived: 'Archived',
};

/** Filter order on /locations. */
export const STATUSES: LocationStatus[] = ['published', 'draft', 'archived'];

export const LOCATION_FIELDS = [
  'name',
  'category',
  'established',
  'status',
  'sprout',
  'plots',
  'payment_programs',
  'programs_verified_on',
  'lat',
  'lng',
  'street',
  'city',
  'state',
  'zip',
  'website',
  'events_url',
  'social_links',
] as const;
export type LocationField = (typeof LOCATION_FIELDS)[number];

export const LOCATION_LIMITS = {
  name: 200,
  street: 200,
  city: 100,
  website: 500,
  events_url: 500,
  /** Raw editor HTML (Lexical markup is wordy); sanitizing shrinks it. */
  social_links: 10_000,
} as const;

export type LocationInput = Pick<typeof locations.$inferInsert, LocationField>;

export type ParseResult =
  | { ok: true; values: LocationInput }
  | { ok: false; errors: Partial<Record<LocationField, string>> };

const isKey = <T extends string>(map: Record<T, string>, v: string): v is T =>
  Object.hasOwn(map, v);

const ESTABLISHED_PATTERN = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/;

/** '1998', '1998-05' or '1998-05-04': a real date, 1800 to today. */
export function isEstablishedDate(v: string): boolean {
  const m = ESTABLISHED_PATTERN.exec(v);
  if (!m) return false;
  const [y, mo = 1, d = 1] = m.slice(1).filter(Boolean).map(Number);
  const date = new Date(Date.UTC(y, mo - 1, d));
  return (
    y >= 1800 &&
    date.getUTCFullYear() === y &&
    date.getUTCMonth() === mo - 1 &&
    date.getUTCDate() === d &&
    date.getTime() <= Date.now()
  );
}

export function parseLocationForm(formData: FormData): ParseResult {
  const errors: Partial<Record<LocationField, string>> = {};
  const str = (f: LocationField) => {
    const v = formData.get(f);
    return typeof v === 'string' ? v.trim() : '';
  };
  const optional = (f: keyof typeof LOCATION_LIMITS) => {
    const v = str(f);
    if (v.length > LOCATION_LIMITS[f]) {
      errors[f] = `Max ${LOCATION_LIMITS[f].toLocaleString()} characters.`;
    }
    return v || null;
  };
  const coord = (f: 'lat' | 'lng', max: number) => {
    const v = str(f);
    if (!v) return null;
    const n = Number(v);
    if (!Number.isFinite(n) || Math.abs(n) > max) {
      errors[f] = `Must be a number between -${max} and ${max}.`;
      return null;
    }
    return n;
  };

  const name = optional('name');
  if (!name) errors.name = 'Required.';

  const category = str('category');
  if (!isKey(CATEGORY_LABELS, category)) errors.category = 'Pick a category.';

  const established = str('established') || null;
  if (established && !isEstablishedDate(established)) {
    errors.established = 'Use YYYY, YYYY-MM or YYYY-MM-DD (not in the future).';
  }

  const status = str('status') || 'draft';
  if (!isKey(STATUS_LABELS, status)) errors.status = 'Pick a status.';

  // Gardens only (locations_sprout_garden_only): dropped for other categories.
  const sprout = formData.get('sprout') === 'on' && category === 'garden';

  // Gardens only too (locations_plots_garden_only); '' = not specified.
  const plotsRaw = str('plots');
  if (plotsRaw && !isKey(PLOT_LABELS, plotsRaw))
    errors.plots = 'Pick an option.';
  const plots =
    category === 'garden' && isKey(PLOT_LABELS, plotsRaw) ? plotsRaw : null;

  // Markets and farms only (locations_programs_not_garden).
  const pickedPrograms = takesPrograms(category)
    ? formData.getAll('payment_programs')
    : [];
  const payment_programs = PAYMENT_PROGRAM_KEYS.filter((p) =>
    pickedPrograms.includes(p),
  );
  if (
    payment_programs.includes('produce_perks') &&
    !payment_programs.includes('snap')
  ) {
    errors.payment_programs = `${PAYMENT_PROGRAMS.produce_perks.label} needs ${PAYMENT_PROGRAMS.snap.label} too.`;
  }
  const programs_verified_on = payment_programs.length
    ? str('programs_verified_on')
    : null;
  if (programs_verified_on !== null) {
    if (
      programs_verified_on.length !== 10 ||
      !isEstablishedDate(programs_verified_on)
    ) {
      errors.programs_verified_on = 'Pick the day this was confirmed.';
    } else if (programs_verified_on > clevelandDay(new Date().toISOString())) {
      errors.programs_verified_on = 'Can’t be in the future.';
    }
  }

  const lat = coord('lat', 90);
  const lng = coord('lng', 180);
  if (!errors.lat && !errors.lng && (lat === null) !== (lng === null)) {
    errors[lat === null ? 'lat' : 'lng'] =
      'Enter both latitude and longitude, or neither.';
  }

  const link = (f: 'website' | 'events_url') => {
    const v = optional(f);
    if (v && !errors[f]) {
      let ok = false;
      try {
        ok = ['http:', 'https:'].includes(new URL(v).protocol);
      } catch {}
      if (!ok) errors[f] = 'Must start with https:// or http://.';
    }
    return v;
  };
  const website = link('website');
  const events_url = link('events_url');

  const street = optional('street');
  const city = optional('city');
  const state = str('state').toUpperCase() || null;
  if (state && !STATE_PATTERN.test(state)) {
    errors.state = 'Two-letter code, e.g. OH.';
  }
  const zip = str('zip') || null;
  if (zip && !ZIP_PATTERN.test(zip)) errors.zip = '5 digits, e.g. 44113.';
  // HTML from the rich-text editor; the server action sanitizes it.
  const social_links = optional('social_links');

  if (Object.keys(errors).length) return { ok: false, errors };
  return {
    ok: true,
    values: {
      name: name!,
      category: category as Category,
      established,
      status: status as LocationStatus,
      sprout,
      plots,
      payment_programs,
      programs_verified_on,
      lat,
      lng,
      street,
      city,
      state,
      zip,
      website,
      events_url,
      social_links,
    },
  };
}
