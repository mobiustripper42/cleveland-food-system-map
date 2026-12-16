import { LandPlot } from 'lucide-react';
import { PLOT_BADGE_LABELS } from '@/lib/locations';
import type { Location } from '@/lib/types';
import { cn } from '@/lib/utils';

/** A garden's plot availability; nothing when not specified. No hooks. */
export function PlotsBadge({
  location,
  className,
}: {
  location: Pick<Location, 'plots'>;
  className?: string;
}) {
  if (!location.plots) return null;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded border border-input px-1.5 text-xs font-medium text-foreground',
        className,
      )}
    >
      <LandPlot aria-hidden className="size-3.5 shrink-0" />
      {PLOT_BADGE_LABELS[location.plots]}
    </span>
  );
}
