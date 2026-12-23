'use client';

import { useState } from 'react';
import { DatePicker } from '@/components/ui/date-picker';
import { FieldError } from '@/components/ui/field-error';
import { Label } from '@/components/ui/label';
import { clevelandDay } from '@/lib/events';
import {
  PAYMENT_PROGRAM_KEYS,
  PAYMENT_PROGRAMS,
  type PaymentProgram,
} from '@/lib/locations';

/**
 * Benefits a market or farm accepts + when that was last confirmed. Posts
 * `payment_programs` (one per tick) and `programs_verified_on`. `onChange`
 * reports the date, which the form's own onChange doesn't see.
 */
export function ProgramFields({
  programs,
  verifiedOn,
  errors,
  onChange,
}: {
  programs: PaymentProgram[];
  verifiedOn: string | null;
  errors: { payment_programs?: string; programs_verified_on?: string };
  onChange?: () => void;
}) {
  const [picked, setPicked] = useState(programs);
  const [date, setDate] = useState(verifiedOn ?? '');
  const [today] = useState(() => clevelandDay(new Date().toISOString()));

  function toggle(p: PaymentProgram, on: boolean) {
    const next = new Set(picked);
    if (on) next.add(p);
    else next.delete(p);
    // Produce Perks works through SNAP: one implies the other.
    if (p === 'produce_perks' && on) next.add('snap');
    if (p === 'snap' && !on) next.delete('produce_perks');
    setPicked(PAYMENT_PROGRAM_KEYS.filter((k) => next.has(k)));
  }

  return (
    <fieldset className="flex flex-col gap-1">
      <legend className="mb-1 text-sm font-medium">Benefits accepted</legend>
      <p className="text-sm text-muted-foreground">
        Shown on the public page and map. People travel for these, so tick only
        what the location has confirmed.
      </p>
      {PAYMENT_PROGRAM_KEYS.map((p) => (
        <div key={p} className="flex min-h-11 items-center gap-3">
          <input
            id={`loc-program-${p}`}
            name="payment_programs"
            value={p}
            type="checkbox"
            checked={picked.includes(p)}
            onChange={(e) => toggle(p, e.target.checked)}
            aria-describedby={`loc-program-${p}-help`}
            className="size-5 shrink-0 accent-brand"
          />
          <div>
            <Label htmlFor={`loc-program-${p}`}>
              {PAYMENT_PROGRAMS[p].label}
            </Label>
            <p
              id={`loc-program-${p}-help`}
              className="text-sm text-muted-foreground"
            >
              {PAYMENT_PROGRAMS[p].help}
            </p>
          </div>
        </div>
      ))}
      <FieldError id="loc-payment_programs-error">
        {errors.payment_programs}
      </FieldError>

      {picked.length > 0 && (
        <div className="mt-2 flex flex-col gap-1 sm:max-w-xs">
          <Label htmlFor="loc-programs_verified_on">Last confirmed *</Label>
          <input type="hidden" name="programs_verified_on" value={date} />
          <DatePicker
            id="loc-programs_verified_on"
            value={date}
            max={today}
            onChange={(d) => {
              setDate(d);
              onChange?.();
            }}
            invalid={Boolean(errors.programs_verified_on)}
            describedBy={
              errors.programs_verified_on
                ? 'loc-programs_verified_on-error'
                : undefined
            }
          />
          <FieldError id="loc-programs_verified_on-error">
            {errors.programs_verified_on}
          </FieldError>
        </div>
      )}
    </fieldset>
  );
}
