import { Sprout } from 'lucide-react';
import { SPROUT_LABEL } from '@/lib/locations';
import type { Location } from '@/lib/types';
import { cn } from '@/lib/utils';

/** "Sprout program" tag for gardens in it; nothing otherwise. No hooks. */
export function SproutBadge({
  location,
  className,
}: {
  location: Pick<Location, 'sprout'>;
  className?: string;
}) {
  if (!location.sprout) return null;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded border border-input px-1.5 text-xs font-medium text-foreground',
        className,
      )}
    >
      <Sprout aria-hidden className="size-3.5 shrink-0" />
      {SPROUT_LABEL}
    </span>
  );
}
