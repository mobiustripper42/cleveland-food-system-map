'use client';

import { useEffect, useId, useState } from 'react';
import { useClevelandNow } from '@/hooks/use-cleveland-now';
import { useDebounced } from '@/hooks/use-debounced';
import {
  AdvancedFilterButton,
  AdvancedFilterPanel,
} from '@/components/map/advanced-filter';
import CategoryFilter from '@/components/map/category-filter';
import { OpenTodayButton, OpenTodayNote } from '@/components/map/open-today';
import SearchBar from '@/components/map/search-bar';
import {
  advancedCount,
  browseQuery,
  DEFAULT_STATUSES,
  isUnlisted,
  matchesAdvanced,
  matchesQuery,
  NO_ADVANCED,
  wardsIn,
  type BrowseState,
  type BrowseView,
} from '@/lib/browse';
import { CATEGORIES, STATUSES, type LocationStatus } from '@/lib/locations';
import type { Category, EditAccess, Location } from '@/lib/types';
import {
  TOGGLE_GROUP,
  toggleClass,
} from '@/components/ui/toggle-group-classes';
import { LocationRow, LocationTile } from './location-tile';

const STATUS_FILTER_LABELS: Record<LocationStatus, string> = {
  published: 'Published',
  draft: 'Drafts',
  archived: 'Archived',
};

/**
 * Filters locally (~100 rows) and mirrors state into the URL with
 * replaceState, so links are shareable without a server round-trip per
 * keystroke. The server renders the same filtered result from the URL.
 */
export default function LocationsBrowser({
  locations,
  managed,
  initial,
  editAccess,
}: {
  /** Published (public, cached). */
  locations: Location[];
  /** Draft/archived rows this user may edit; [] hides the status filter. */
  managed: Location[];
  initial: BrowseState;
  /** Streamed; resolves per request. Shows Edit links where allowed. */
  editAccess: EditAccess;
}) {
  const [categories, setCategories] = useState(initial.categories);
  const [statuses, setStatuses] = useState(initial.statuses);
  const [query, setQuery] = useState(initial.q);
  const debouncedQuery = useDebounced(query);
  const [view, setView] = useState<BrowseView>(initial.view);
  const [advanced, setAdvanced] = useState(initial.advanced);
  // Open from the start when a link arrives with filters on.
  const [filtersOpen, setFiltersOpen] = useState(
    advancedCount(initial.advanced) > 0,
  );
  const filtersId = useId();

  // Nothing but published to show: ignore ?status= (and drop it from the URL).
  const canFilterStatus = managed.length > 0;
  const activeStatuses = canFilterStatus ? statuses : DEFAULT_STATUSES;

  useEffect(() => {
    const qs = browseQuery({
      categories,
      statuses: activeStatuses,
      q: debouncedQuery,
      view,
      advanced,
    });
    if (qs !== window.location.search) {
      window.history.replaceState(null, '', window.location.pathname + qs);
    }
  }, [categories, activeStatuses, debouncedQuery, view, advanced]);

  const all = [...locations, ...managed];
  const now = useClevelandNow();
  const byQuery = all.filter((l) => matchesQuery(l, debouncedQuery));
  const byName = byQuery.filter((l) => matchesAdvanced(l, advanced, now));
  const unlisted = byQuery.filter(
    (l) =>
      isUnlisted(l) &&
      categories.includes(l.category) &&
      activeStatuses.includes(l.status) &&
      matchesAdvanced(l, { ...advanced, openToday: false }, now),
  ).length;
  const statusCounts = { published: 0, draft: 0, archived: 0 } as Record<
    LocationStatus,
    number
  >;
  for (const l of byName)
    if (categories.includes(l.category)) statusCounts[l.status]++;
  const byStatus = byName.filter((l) => activeStatuses.includes(l.status));
  const counts = { garden: 0, farm: 0, market: 0 } as Record<Category, number>;
  for (const l of byStatus) counts[l.category]++;
  const shown = byStatus
    .filter((l) => categories.includes(l.category))
    .sort((a, b) => a.name.localeCompare(b.name));

  function toggleStatus(s: LocationStatus) {
    const on = statuses.includes(s);
    if (on && statuses.length === 1) return; // keep at least one
    setStatuses(
      on
        ? statuses.filter((x) => x !== s)
        : STATUSES.filter((x) => x === s || statuses.includes(x)),
    );
  }

  return (
    <div className="flex flex-col">
      <SearchBar value={query} onChange={setQuery} />
      <CategoryFilter
        activeCategories={categories}
        counts={counts}
        onChange={setCategories}
        extra={
          <>
            <OpenTodayButton
              on={advanced.openToday}
              onChange={(openToday) => setAdvanced({ ...advanced, openToday })}
            />
            <AdvancedFilterButton
              value={advanced}
              open={filtersOpen}
              onToggle={() => setFiltersOpen((o) => !o)}
              controls={filtersId}
            />
          </>
        }
      />
      {filtersOpen && (
        <AdvancedFilterPanel
          id={filtersId}
          value={advanced}
          onChange={setAdvanced}
          wards={wardsIn(all)}
        />
      )}

      <OpenTodayNote
        on={advanced.openToday}
        shown={shown.length}
        unlisted={unlisted}
      />

      {canFilterStatus && (
        <div className="flex flex-wrap items-center gap-2 px-3 pt-2">
          <span
            id="status-filter-label"
            className="text-sm text-muted-foreground"
          >
            Status
          </span>
          <div
            role="group"
            aria-labelledby="status-filter-label"
            className={TOGGLE_GROUP}
          >
            {STATUSES.map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={statuses.includes(s)}
                onClick={() => toggleStatus(s)}
                className={toggleClass(statuses.includes(s))}
              >
                {STATUS_FILTER_LABELS[s]} {statusCounts[s]}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="flex items-center justify-between gap-3 px-3 py-2">
        <p className="text-sm text-muted-foreground" aria-live="polite">
          {shown.length} {shown.length === 1 ? 'location' : 'locations'}
        </p>
        <div role="group" aria-label="Layout" className={TOGGLE_GROUP}>
          {(['tiles', 'list'] as const).map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={view === v}
              onClick={() => setView(v)}
              className={toggleClass(view === v)}
            >
              {v === 'tiles' ? 'Tiles' : 'List'}
            </button>
          ))}
        </div>
      </div>

      {shown.length === 0 ? (
        <div className="flex flex-col items-center gap-3 px-3 py-8 text-center text-muted-foreground">
          <p>No locations match.</p>
          {(query ||
            categories.length < CATEGORIES.length ||
            advanced.openToday ||
            advancedCount(advanced) > 0) && (
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setCategories(CATEGORIES);
                setAdvanced(NO_ADVANCED);
              }}
              className="link inline-flex min-h-11 cursor-pointer items-center"
            >
              Clear search and filters
            </button>
          )}
        </div>
      ) : view === 'tiles' ? (
        <ul className="grid grid-cols-1 gap-3 px-3 pb-6 sm:grid-cols-2 lg:grid-cols-3">
          {shown.map((l) => (
            <LocationTile key={l.id} location={l} editAccess={editAccess} />
          ))}
        </ul>
      ) : (
        <ul className="divide-y divide-border px-3 pb-6">
          {shown.map((l) => (
            <LocationRow key={l.id} location={l} editAccess={editAccess} />
          ))}
        </ul>
      )}
    </div>
  );
}
