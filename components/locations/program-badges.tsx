import { Carrot, CreditCard, Ticket, TicketCheck } from 'lucide-react';
import { PAYMENT_PROGRAMS, type PaymentProgram } from '@/lib/locations';
import type { Location } from '@/lib/types';
import { cn } from '@/lib/utils';

const ICONS: Record<PaymentProgram, typeof Carrot> = {
  snap: CreditCard,
  produce_perks: Carrot,
  wic: Ticket,
  senior_fmnp: TicketCheck,
};

/** One tag per benefit program a location accepts; none = nothing. No hooks. */
export function ProgramBadges({
  location,
  className,
}: {
  location: Pick<Location, 'payment_programs'>;
  className?: string;
}) {
  return location.payment_programs.map((p) => {
    const Icon = ICONS[p];
    return (
      <span
        key={p}
        className={cn(
          'inline-flex items-center gap-1 rounded border border-input px-1.5 text-xs font-medium text-foreground',
          className,
        )}
      >
        <Icon aria-hidden className="size-3.5 shrink-0" />
        <span className="sr-only">Accepts </span>
        {PAYMENT_PROGRAMS[p].label}
      </span>
    );
  });
}
