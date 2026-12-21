'use client';

import { useState } from 'react';
import { DatePicker } from '@/components/ui/date-picker';
import { FieldError } from '@/components/ui/field-error';
import { fieldClass } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatTime } from '@/lib/format';
import { clevelandDay, isoToLocalInput } from '@/lib/events';

const pad = (n: number) => String(n).padStart(2, '0');

/** Every 15 minutes, 'HH:MM'. */
const TIMES = Array.from(
  { length: 96 },
  (_, i) => `${pad(Math.floor(i / 4))}:${pad((i % 4) * 15)}`,
);

const minutesOf = (t: string) => {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
};

/** Wall-clock minutes since the epoch (no zone: only differences matter). */
function wall(day: string, time: string) {
  const [y, mo, d] = day.split('-').map(Number);
  return Date.UTC(y, mo - 1, d) / 60_000 + minutesOf(time);
}
function fromWall(n: number) {
  const d = new Date(Math.floor(n / 1440) * 86_400_000);
  const m = ((n % 1440) + 1440) % 1440;
  return {
    day: `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`,
    time: `${pad(Math.floor(m / 60))}:${pad(m % 60)}`,
  };
}

/** '(30 min)', '(1 hr)', '(2 hrs 15 min)'. */
function durationLabel(mins: number) {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  const hrs = h ? `${h} ${h === 1 ? 'hr' : 'hrs'}` : '';
  const min = m ? `${m} min` : '';
  return `(${[hrs, min].filter(Boolean).join(' ')})`;
}

/** The grid plus a saved off-grid value (e.g. 9:10), in order. */
function timeOptions(current: string) {
  return TIMES.includes(current) ? TIMES : [...TIMES, current].sort();
}

const LATEST = TIMES[TIMES.length - 1];

/**
 * When an event happens: a date (calendar) plus start and end times
 * (15-minute lists), with "Ends on a different day" for multi-day events.
 * Posts `starts_at` / `ends_at` as 'YYYY-MM-DDTHH:mm' Cleveland time, the
 * shape parseEventForm reads. Changing the start keeps the duration.
 */
export function EventWhenFields({
  idPrefix,
  startsAt,
  endsAt,
  errors,
  onChange,
}: {
  idPrefix: string;
  /** Saved ISO instants, when editing. */
  startsAt?: string;
  endsAt?: string;
  errors: { starts_at?: string; ends_at?: string };
  onChange: () => void;
}) {
  const ids = {
    date: `${idPrefix}-date`,
    start: `${idPrefix}-start`,
    endDate: `${idPrefix}-end-date`,
    end: `${idPrefix}-end`,
    multi: `${idPrefix}-multi`,
    startError: `${idPrefix}-start-error`,
    endError: `${idPrefix}-end-error`,
  };
  const [init] = useState(() => {
    const s = startsAt ? isoToLocalInput(startsAt) : '';
    const e = endsAt ? isoToLocalInput(endsAt) : '';
    return {
      date: s.slice(0, 10),
      start: s.slice(11) || '09:00',
      endDate: e.slice(0, 10),
      end: e.slice(11) || '11:00',
      // New events can't start in the past; saved ones keep their dates.
      min: startsAt ? undefined : clevelandDay(new Date().toISOString()),
    };
  });
  const [date, setDate] = useState(init.date);
  const [start, setStart] = useState(init.start);
  const [multi, setMulti] = useState(
    Boolean(init.endDate && init.endDate !== init.date),
  );
  const [endDate, setEndDate] = useState(init.endDate || init.date);
  const [end, setEnd] = useState(init.end);

  const effectiveEndDate = multi ? endDate || date : date;
  // Duration in minutes, from whatever is set (dates may still be blank).
  const duration = Math.max(
    0,
    date && effectiveEndDate
      ? wall(effectiveEndDate, end) - wall(date, start)
      : minutesOf(end) - minutesOf(start),
  );

  /** New start (day and/or time): the end moves with it, same duration. */
  function moveStart(nextDate: string, nextStart: string) {
    onChange();
    setDate(nextDate);
    setStart(nextStart);
    if (!nextDate) return;
    const moved = fromWall(wall(nextDate, nextStart) + duration);
    if (multi) {
      setEndDate(moved.day);
      setEnd(moved.time);
    } else if (moved.day === nextDate) {
      setEnd(moved.time);
    } else {
      // Would run past midnight: stop at the day's last slot.
      setEnd(nextStart > LATEST ? nextStart : LATEST);
    }
  }

  function toggleMulti(on: boolean) {
    onChange();
    setMulti(on);
    if (on) {
      if (date) setEndDate(fromWall(wall(date, '00:00') + 1440).day);
    } else {
      setEndDate(date);
      if (end <= start) {
        const later = TIMES.find((t) => t > start);
        setEnd(later ?? start);
      }
    }
  }

  // Single day: only times after the start, each with its duration.
  const startMins = minutesOf(start);
  const endChoices = multi
    ? timeOptions(end)
    : timeOptions(end).filter((t) => t > start || t === end);

  const startValue = date ? `${date}T${start}` : '';
  const endValue = date ? `${effectiveEndDate}T${end}` : '';

  return (
    <fieldset className="flex flex-col gap-3">
      <legend className="mb-1 font-medium">When</legend>
      <input type="hidden" name="starts_at" value={startValue} />
      <input type="hidden" name="ends_at" value={endValue} />

      <div className="grid grid-cols-2 gap-3">
        <div
          className={
            multi
              ? 'flex flex-col gap-1'
              : 'col-span-2 flex flex-col gap-1 sm:max-w-xs'
          }
        >
          <Label htmlFor={ids.date}>{multi ? 'Start date' : 'Date'}</Label>
          <DatePicker
            id={ids.date}
            value={date}
            min={init.min}
            onChange={(d) => moveStart(d, start)}
            invalid={Boolean(errors.starts_at)}
            describedBy={errors.starts_at ? ids.startError : undefined}
          />
        </div>
        <div className="flex flex-col gap-1">
          <Label htmlFor={ids.start}>{multi ? 'Start time' : 'Starts'}</Label>
          <select
            id={ids.start}
            value={start}
            onChange={(e) => moveStart(date, e.currentTarget.value)}
            className={fieldClass}
          >
            {timeOptions(start).map((t) => (
              <option key={t} value={t}>
                {formatTime(t)}
              </option>
            ))}
          </select>
        </div>

        {multi && (
          <div className="flex flex-col gap-1">
            <Label htmlFor={ids.endDate}>End date</Label>
            <DatePicker
              id={ids.endDate}
              value={endDate}
              min={date || init.min}
              onChange={(d) => {
                onChange();
                setEndDate(d);
              }}
              invalid={Boolean(errors.ends_at)}
              describedBy={errors.ends_at ? ids.endError : undefined}
            />
          </div>
        )}
        <div className="flex flex-col gap-1">
          <Label htmlFor={ids.end}>{multi ? 'End time' : 'Ends'}</Label>
          <select
            id={ids.end}
            value={end}
            onChange={(e) => {
              onChange();
              setEnd(e.currentTarget.value);
            }}
            aria-invalid={errors.ends_at ? true : undefined}
            aria-describedby={errors.ends_at ? ids.endError : undefined}
            className={fieldClass}
          >
            {endChoices.map((t) => (
              <option key={t} value={t}>
                {formatTime(t)}
                {!multi && t > start
                  ? ` ${durationLabel(minutesOf(t) - startMins)}`
                  : ''}
              </option>
            ))}
          </select>
        </div>
      </div>

      <FieldError id={ids.startError}>
        {errors.starts_at && `Date: ${errors.starts_at}`}
      </FieldError>
      <FieldError id={ids.endError}>
        {errors.ends_at && `End: ${errors.ends_at}`}
      </FieldError>

      <label
        htmlFor={ids.multi}
        className="inline-flex min-h-11 items-center gap-2 self-start text-base md:text-sm"
      >
        <input
          id={ids.multi}
          type="checkbox"
          checked={multi}
          onChange={(e) => toggleMulti(e.currentTarget.checked)}
          className="size-5"
        />
        Ends on a different day
      </label>
    </fieldset>
  );
}
