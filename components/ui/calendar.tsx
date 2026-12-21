'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import type * as React from 'react';
import { DayPicker } from 'react-day-picker';

import { cn } from '@/lib/utils';

/**
 * Month calendar (react-day-picker, unstyled; classes here). Every day looks
 * the same — no weekend tint, no red. Selected = solid black, today =
 * outlined + bold, so neither relies on color. Days are 44px from 360px up
 * (40px below so seven fit at 320px).
 */
export function Calendar({
  className,
  classNames,
  ...props
}: React.ComponentProps<typeof DayPicker>) {
  const cell = 'size-10 min-[360px]:size-11';
  return (
    <DayPicker
      showOutsideDays
      className={cn('p-1', className)}
      classNames={{
        months: 'relative flex flex-col',
        month: 'flex flex-col gap-2',
        month_caption: 'flex h-11 items-center justify-center',
        caption_label: 'text-base font-semibold',
        nav: 'absolute inset-x-0 top-0 flex h-11 items-center justify-between',
        button_previous: cn(
          'inline-flex size-11 items-center justify-center rounded-md hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40',
        ),
        button_next: cn(
          'inline-flex size-11 items-center justify-center rounded-md hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40',
        ),
        month_grid: 'border-collapse',
        weekdays: 'flex',
        weekday: cn(
          cell,
          'flex items-center justify-center text-sm font-normal text-muted-foreground',
        ),
        week: 'flex',
        day: cn(cell, 'p-0 text-center'),
        day_button: cn(
          cell,
          'inline-flex items-center justify-center rounded-md text-base tabular-nums hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 md:text-sm',
        ),
        selected:
          '[&>button]:bg-primary [&>button]:font-semibold [&>button]:text-primary-foreground [&>button]:hover:bg-primary',
        today:
          '[&>button]:font-bold [&>button]:ring-1 [&>button]:ring-foreground',
        outside: 'text-muted-foreground',
        disabled:
          '[&>button]:cursor-not-allowed [&>button]:text-muted-foreground/50 [&>button]:line-through [&>button]:hover:bg-transparent',
        hidden: 'invisible',
        ...classNames,
      }}
      components={{
        Chevron: ({ orientation }) =>
          orientation === 'left' ? (
            <ChevronLeft aria-hidden className="size-5" />
          ) : (
            <ChevronRight aria-hidden className="size-5" />
          ),
      }}
      {...props}
    />
  );
}
