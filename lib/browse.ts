/**
 * /locations URL state: ?category=garden&status=draft&q=oak&view=list, plus
 * ?open=1 (open today) and the advanced filters
 * ?sprout=1&ward=5&plots=yes&plots=waitlist&accepts=snap.
 * Client + server safe. Defaults are omitted from the URL. `status` only
 * matters to users with non-published rows; the list ignores it otherwise.
 */
import { type HoursNow, type HoursRow, isOpenToday } from '@/lib/hours';
import {
  CATEGORIES,
  PAYMENT_PROGRAM_KEYS,
  STATUSES,
  type LocationStatus,
  type PaymentProgram,
  type PlotAvailability,
} from '@/lib/locations';
import type { Category } from '@/lib/types';

/** Plot answers worth filtering for: somewhere a visitor could get a plot. */
export const PLOT_FILTERS = [
  'yes',
  'waitlist',
] as const satisfies readonly PlotAvailability[];
export type PlotFilter = (typeof PLOT_FILTERS)[number];

/** Filters beyond category and search: "Open today" + the "Filters" panel. */
export type AdvancedFilters = {
  /** Only places listed as open now or later today. */
  openToday: boolean;
  /** Only gardens in the Sprout program. */
  sprout: boolean;
  /** Only this council ward; null = any. */
  ward: number | null;
  /** Only gardens with one of these plot answers; [] = any. */
  plots: PlotFilter[];
  /** Only places accepting at least one of these; [] = any. */
  programs: PaymentProgram[];
};

export const NO_ADVANCED: AdvancedFilters = {
  openToday: false,
  sprout: false,
  ward: null,
  plots: [],
  programs: [],
};

/** How many panel filters are on (the button's badge); not "Open today". */
export function advancedCount({
  sprout,
  ward,
  plots,
  programs,
}: AdvancedFilters) {
  return (
    Number(sprout) +
    Number(ward !== null) +
    Number(plots.length > 0) +
    Number(programs.length > 0)
  );
}

/**
 * One rule for the map and the list, like matchesQuery. `now` is null until
 * the browser knows the time (useClevelandNow): "Open today" waits for it.
 */
export function matchesAdvanced(
  l: {
    sprout: boolean;
    ward: number | null;
    plots: PlotAvailability | null;
    schedules: HoursRow[];
    payment_programs: PaymentProgram[];
  },
  { openToday, sprout, ward, plots, programs }: AdvancedFilters,
  now: HoursNow | null,
): boolean {
  if (openToday && now && !isOpenToday(l.schedules, now)) return false;
  if (sprout && !l.sprout) return false;
  if (ward !== null && l.ward !== ward) return false;
  if (plots.length && !(plots as PlotAvailability[]).includes(l.plots!))
    return false;
  if (programs.length && !programs.some((p) => l.payment_programs.includes(p)))
    return false;
  return true;
}

/**
 * Markets and farms with no hours, among places passing every other filter:
 * what "Open today" can't answer for. Gardens rarely keep hours.
 */
export const isUnlisted = (l: { category: Category; schedules: HoursRow[] }) =>
  l.category !== 'garden' && l.schedules.length === 0;

/** Distinct wards among these locations, ascending (the ward dropdown). */
export function wardsIn(locations: { ward: number | null }[]): number[] {
  const set = new Set<number>();
  for (const l of locations) if (l.ward !== null) set.add(l.ward);
  return [...set].sort((a, b) => a - b);
}

export const VIEWS = ['tiles', 'list'] as const;
export type BrowseView = (typeof VIEWS)[number];

export type BrowseState = {
  categories: Category[];
  statuses: LocationStatus[];
  q: string;
  view: BrowseView;
  advanced: AdvancedFilters;
};

export const DEFAULT_STATUSES: LocationStatus[] = ['published'];

type Params = Record<string, string | string[] | undefined>;

const all = (v: string | string[] | undefined) =>
  v === undefined ? [] : Array.isArray(v) ? v : [v];

export function parseBrowseParams(params: Params): BrowseState {
  const picked = all(params.category).flatMap((c) => c.split(','));
  const categories = CATEGORIES.filter((c) => picked.includes(c));
  const pickedStatus = all(params.status).flatMap((s) => s.split(','));
  const statuses = STATUSES.filter((s) => pickedStatus.includes(s));
  const view = all(params.view)[0];
  const ward = Number(all(params.ward)[0]);
  const pickedPlots = all(params.plots).flatMap((p) => p.split(','));
  const pickedPrograms = all(params.accepts).flatMap((p) => p.split(','));
  return {
    categories: categories.length ? categories : CATEGORIES,
    statuses: statuses.length ? statuses : DEFAULT_STATUSES,
    q: (all(params.q)[0] ?? '').slice(0, 200),
    view: VIEWS.includes(view as BrowseView) ? (view as BrowseView) : 'tiles',
    advanced: {
      openToday: all(params.open)[0] === '1',
      sprout: all(params.sprout)[0] === '1',
      ward: Number.isInteger(ward) && ward >= 1 && ward <= 99 ? ward : null,
      plots: PLOT_FILTERS.filter((p) => pickedPlots.includes(p)),
      programs: PAYMENT_PROGRAM_KEYS.filter((p) => pickedPrograms.includes(p)),
    },
  };
}

/** '?category=garden&q=oak' or '' when everything is default. */
export function browseQuery({
  categories,
  statuses,
  q,
  view,
  advanced,
}: BrowseState): string {
  const sp = new URLSearchParams();
  if (categories.length < CATEGORIES.length) {
    for (const c of CATEGORIES)
      if (categories.includes(c)) sp.append('category', c);
  }
  if (
    statuses.length !== DEFAULT_STATUSES.length ||
    statuses.some((s) => !DEFAULT_STATUSES.includes(s))
  ) {
    for (const s of STATUSES) if (statuses.includes(s)) sp.append('status', s);
  }
  if (q.trim()) sp.set('q', q.trim());
  if (view !== 'tiles') sp.set('view', view);
  if (advanced.openToday) sp.set('open', '1');
  if (advanced.sprout) sp.set('sprout', '1');
  if (advanced.ward !== null) sp.set('ward', String(advanced.ward));
  for (const p of PLOT_FILTERS)
    if (advanced.plots.includes(p)) sp.append('plots', p);
  for (const p of advanced.programs) sp.append('accepts', p);
  const s = sp.toString();
  return s ? `?${s}` : '';
}

/**
 * Case-insensitive match on name or About text. One rule for the map and the
 * list, so the same search finds the same places on both.
 */
export function matchesQuery(
  l: { name: string; about_text: string },
  q: string,
): boolean {
  const needle = q.trim().toLowerCase();
  return (
    !needle ||
    l.name.toLowerCase().includes(needle) ||
    l.about_text.toLowerCase().includes(needle)
  );
}
