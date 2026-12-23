'use client';

import { SlidersHorizontal } from 'lucide-react';
import { useId } from 'react';
import { fieldClass } from '@/components/ui/input';
import {
  TOGGLE_GROUP,
  toggleClass,
} from '@/components/ui/toggle-group-classes';
import {
  advancedCount,
  NO_ADVANCED,
  PLOT_FILTERS,
  type AdvancedFilters,
  type PlotFilter,
} from '@/lib/browse';
import {
  PAYMENT_PROGRAM_KEYS,
  PAYMENT_PROGRAMS,
  type PaymentProgram,
  SPROUT_LABEL,
} from '@/lib/locations';
import { cn } from '@/lib/utils';

const PLOT_FILTER_LABELS: Record<PlotFilter, string> = {
  yes: 'Available',
  waitlist: 'Waitlist',
};

/** The "Filters" disclosure button; sits in the category row. */
export function AdvancedFilterButton({
  value,
  open,
  onToggle,
  controls,
}: {
  value: AdvancedFilters;
  open: boolean;
  onToggle: () => void;
  /** id of the AdvancedFilterPanel. */
  controls: string;
}) {
  const n = advancedCount(value);
  return (
    <button
      type="button"
      aria-expanded={open}
      aria-controls={controls}
      onClick={onToggle}
      className={cn(
        'inline-flex min-h-11 shrink-0 cursor-pointer touch-manipulation items-center gap-1.5 whitespace-nowrap rounded-full border-2 border-input px-3.5 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
        open ? 'bg-muted' : 'bg-background hover:bg-muted',
      )}
    >
      <SlidersHorizontal aria-hidden className="size-4" />
      Filters
      {n > 0 && (
        <span className="rounded-full bg-foreground px-1.5 text-xs font-semibold tabular-nums text-background">
          {n}
          <span className="sr-only"> on</span>
        </span>
      )}
    </button>
  );
}

/** Benefits, Sprout, plots, ward. Rendered only while open. */
export function AdvancedFilterPanel({
  id,
  value,
  onChange,
  wards,
}: {
  id: string;
  value: AdvancedFilters;
  onChange: (value: AdvancedFilters) => void;
  /** Wards present in the data, ascending. */
  wards: number[];
}) {
  const uid = useId();
  const set = (patch: Partial<AdvancedFilters>) =>
    onChange({ ...value, ...patch });

  function togglePlots(p: PlotFilter) {
    const on = value.plots.includes(p);
    set({
      plots: PLOT_FILTERS.filter((x) =>
        x === p ? !on : value.plots.includes(x),
      ),
    });
  }

  function toggleProgram(p: PaymentProgram) {
    const on = value.programs.includes(p);
    set({
      programs: PAYMENT_PROGRAM_KEYS.filter((x) =>
        x === p ? !on : value.programs.includes(x),
      ),
    });
  }

  return (
    <div
      id={id}
      role="group"
      aria-label="More filters"
      className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-border bg-background px-3 py-2"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span id={`${uid}-programs`} className="text-sm text-muted-foreground">
          Accepts
        </span>
        {/* Separate buttons, not TOGGLE_GROUP: four wrap on a phone. */}
        <div
          role="group"
          aria-labelledby={`${uid}-programs`}
          className="flex flex-wrap gap-2 text-sm"
        >
          {PAYMENT_PROGRAM_KEYS.map((p) => (
            <button
              key={p}
              type="button"
              aria-pressed={value.programs.includes(p)}
              onClick={() => toggleProgram(p)}
              className={cn(
                toggleClass(value.programs.includes(p)),
                'rounded-md border border-input',
              )}
            >
              {PAYMENT_PROGRAMS[p].label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex min-h-11 items-center gap-3">
        <input
          id={`${uid}-sprout`}
          type="checkbox"
          checked={value.sprout}
          onChange={(e) => set({ sprout: e.target.checked })}
          className="size-5 accent-brand"
        />
        <label htmlFor={`${uid}-sprout`} className="text-sm">
          {SPROUT_LABEL}
        </label>
      </div>

      <div className="flex items-center gap-2">
        <span id={`${uid}-plots`} className="text-sm text-muted-foreground">
          Plots
        </span>
        <div
          role="group"
          aria-labelledby={`${uid}-plots`}
          className={TOGGLE_GROUP}
        >
          {PLOT_FILTERS.map((p) => (
            <button
              key={p}
              type="button"
              aria-pressed={value.plots.includes(p)}
              onClick={() => togglePlots(p)}
              className={toggleClass(value.plots.includes(p))}
            >
              {PLOT_FILTER_LABELS[p]}
            </button>
          ))}
        </div>
      </div>

      <div className="flex items-center gap-2">
        <label
          htmlFor={`${uid}-ward`}
          className="text-sm text-muted-foreground"
        >
          Ward
        </label>
        <select
          id={`${uid}-ward`}
          value={value.ward ?? ''}
          onChange={(e) =>
            set({ ward: e.target.value ? Number(e.target.value) : null })
          }
          className={cn(fieldClass, 'w-auto')}
        >
          <option value="">All wards</option>
          {/* Keep a ward from the URL selectable even if nothing's in it. */}
          {(value.ward !== null && !wards.includes(value.ward)
            ? [...wards, value.ward].sort((a, b) => a - b)
            : wards
          ).map((w) => (
            <option key={w} value={w}>
              Ward {w}
            </option>
          ))}
        </select>
      </div>

      {advancedCount(value) > 0 && (
        <button
          type="button"
          onClick={() =>
            onChange({ ...NO_ADVANCED, openToday: value.openToday })
          }
          className="link inline-flex min-h-11 cursor-pointer items-center text-sm"
        >
          Clear filters
        </button>
      )}
    </div>
  );
}
