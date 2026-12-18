/**
 * /locations URL state: ?category=garden&status=draft&q=oak&view=list, plus
 * the advanced filters ?sprout=1&ward=5&plots=yes&plots=waitlist.
 * Client + server safe. Defaults are omitted from the URL. `status` only
 * matters to users with non-published rows; the list ignores it otherwise.
 */
import {
  CATEGORIES,
  STATUSES,
  type LocationStatus,
  type PlotAvailability,
} from '@/lib/locations';
import type { Category } from '@/lib/types';

/** Plot answers worth filtering for: somewhere a visitor could get a plot. */
export const PLOT_FILTERS = [
  'yes',
  'waitlist',
] as const satisfies readonly PlotAvailability[];
export type PlotFilter = (typeof PLOT_FILTERS)[number];

/** Filters behind the "Filters" button on the map and the list. */
export type AdvancedFilters = {
  /** Only gardens in the Sprout program. */
  sprout: boolean;
  /** Only this council ward; null = any. */
  ward: number | null;
  /** Only gardens with one of these plot answers; [] = any. */
  plots: PlotFilter[];
};

export const NO_ADVANCED: AdvancedFilters = {
  sprout: false,
  ward: null,
  plots: [],
};

/** How many advanced filters are on (the button's badge). */
export function advancedCount({ sprout, ward, plots }: AdvancedFilters) {
  return Number(sprout) + Number(ward !== null) + Number(plots.length > 0);
}

/** One rule for the map and the list, like matchesQuery. */
export function matchesAdvanced(
  l: { sprout: boolean; ward: number | null; plots: PlotAvailability | null },
  { sprout, ward, plots }: AdvancedFilters,
): boolean {
  if (sprout && !l.sprout) return false;
  if (ward !== null && l.ward !== ward) return false;
  if (plots.length && !(plots as PlotAvailability[]).includes(l.plots!))
    return false;
  return true;
}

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
  return {
    categories: categories.length ? categories : CATEGORIES,
    statuses: statuses.length ? statuses : DEFAULT_STATUSES,
    q: (all(params.q)[0] ?? '').slice(0, 200),
    view: VIEWS.includes(view as BrowseView) ? (view as BrowseView) : 'tiles',
    advanced: {
      sprout: all(params.sprout)[0] === '1',
      ward: Number.isInteger(ward) && ward >= 1 && ward <= 99 ? ward : null,
      plots: PLOT_FILTERS.filter((p) => pickedPlots.includes(p)),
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
  if (advanced.sprout) sp.set('sprout', '1');
  if (advanced.ward !== null) sp.set('ward', String(advanced.ward));
  for (const p of PLOT_FILTERS)
    if (advanced.plots.includes(p)) sp.append('plots', p);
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
