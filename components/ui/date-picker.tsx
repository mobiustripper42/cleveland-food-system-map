'use client';

import { CalendarDays } from 'lucide-react';
import { useState } from 'react';
import { Calendar } from '@/components/ui/calendar';
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover';
import { cn } from '@/lib/utils';

/** 'YYYY-MM-DD' ⇄ a Date at local midnight (a calendar day, no zone math). */
function toDate(day: string): Date | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : undefined;
}
function toDay(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

const display = new Intl.DateTimeFormat('en-US', {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});

/**
 * A button showing the picked day ('Sat, Jun 7, 2026') that opens a month
 * calendar. Picking a day is the commit — the calendar closes, no Done
 * button. Label it with `<Label htmlFor={id}>`. Value is 'YYYY-MM-DD' or ''.
 */
export function DatePicker({
  id,
  value,
  onChange,
  min,
  max,
  placeholder = 'Pick a date',
  invalid,
  describedBy,
}: {
  id: string;
  value: string;
  onChange: (day: string) => void;
  /** Earliest pickable day, 'YYYY-MM-DD'. */
  min?: string;
  /** Latest pickable day, 'YYYY-MM-DD'. */
  max?: string;
  placeholder?: string;
  invalid?: boolean;
  describedBy?: string;
}) {
  const [open, setOpen] = useState(false);
  const selected = toDate(value);
  const minDate = min ? toDate(min) : undefined;
  const maxDate = max ? toDate(max) : undefined;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          id={id}
          type="button"
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          className={cn(
            'flex h-11 w-full items-center gap-2 rounded-md border border-input bg-background px-3 text-left text-base shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 aria-[invalid=true]:border-2 aria-[invalid=true]:border-foreground md:text-sm',
            !selected && 'text-muted-foreground',
          )}
        >
          <CalendarDays aria-hidden className="size-4 shrink-0" />
          <span className="truncate">
            {selected ? display.format(selected) : placeholder}
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent>
        <Calendar
          mode="single"
          autoFocus
          selected={selected}
          defaultMonth={selected ?? minDate}
          disabled={[
            ...(minDate ? [{ before: minDate }] : []),
            ...(maxDate ? [{ after: maxDate }] : []),
          ]}
          onSelect={(d) => {
            if (!d) return; // Re-picking the selected day keeps it.
            onChange(toDay(d));
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
