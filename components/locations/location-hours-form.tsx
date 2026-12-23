'use client';

import { Copy, Plus, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState, useTransition } from 'react';
import {
  saveHours,
  type SaveHoursResult,
} from '@/app/(site)/locations/hours-actions';
import { Button } from '@/components/ui/button';
import { DatePicker } from '@/components/ui/date-picker';
import { FieldError, FormStatus } from '@/components/ui/field-error';
import { fieldClass, Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  focusFirstInvalid,
  useUnsavedChangesGuard,
} from '@/hooks/use-unsaved-changes-guard';
import { formatTime, WEEKDAYS_LONG } from '@/lib/format';
import {
  HOURS_LIMITS,
  type HoursErrors,
  type HoursInput,
  parseHours,
} from '@/lib/hours';
import { timeOptions } from '@/lib/time-options';
import type { MarketSchedule } from '@/lib/types';

type Row = {
  key: string;
  day_of_week: number;
  opens_at: string;
  closes_at: string;
  /** Off = year-round; the dates are kept in case it's switched back. */
  seasonal: boolean;
  season_start: string;
  season_end: string;
  notes: string;
};

const NEW_ROW: Omit<Row, 'key'> = {
  day_of_week: 6,
  opens_at: '09:00',
  closes_at: '13:00',
  seasonal: false,
  season_start: '',
  season_end: '',
  notes: '',
};

const toRow = (s: MarketSchedule): Row => ({
  key: s.id,
  day_of_week: s.day_of_week,
  opens_at: s.opens_at.slice(0, 5),
  closes_at: s.closes_at.slice(0, 5),
  seasonal: Boolean(s.season_start),
  season_start: s.season_start ?? '',
  season_end: s.season_end ?? '',
  notes: s.notes ?? '',
});

const toInput = (r: Row): HoursInput => ({
  day_of_week: r.day_of_week,
  opens_at: r.opens_at,
  closes_at: r.closes_at,
  season_start: r.seasonal ? r.season_start : null,
  season_end: r.seasonal ? r.season_end : null,
  notes: r.notes,
});

/** The Hours tab: one row per open weekday (per season), one Save for all. */
export function LocationHoursForm({
  locationId,
  schedules,
  onDirtyChange,
}: {
  locationId: string;
  schedules: MarketSchedule[];
  onDirtyChange?: (dirty: boolean) => void;
}) {
  // Loaded once, like the content sections: a save's refresh() must not
  // replace what's being typed.
  const [rows, setRows] = useState<Row[]>(() => schedules.map(toRow));
  const [errors, setErrors] = useState<Record<string, HoursErrors>>({});
  const [result, setResult] = useState<SaveHoursResult | null>(null);
  const [dirty, setDirty] = useState(false);
  const [pending, startSave] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  // Bumped per edit, so a save doesn't clear "unsaved" for later typing.
  const edits = useRef(0);
  // Row to focus once it has rendered (Add, Copy).
  const focusKey = useRef<string | null>(null);

  useUnsavedChangesGuard(dirty);
  useEffect(() => onDirtyChange?.(dirty), [dirty, onDirtyChange]);
  useEffect(() => {
    if (!focusKey.current) return;
    document.getElementById(`hours-${focusKey.current}-day`)?.focus();
    focusKey.current = null;
  }, [rows]);

  function edit(next: Row[]) {
    edits.current++;
    setRows(next);
    setDirty(true);
    setResult(null);
  }
  function patch(key: string, p: Partial<Row>) {
    edit(rows.map((r) => (r.key === key ? { ...r, ...p } : r)));
    // Its errors are about the old values.
    setErrors((cur) => ({ ...cur, [key]: {} }));
  }
  function insert(after: number, row: Omit<Row, 'key'>) {
    const key = crypto.randomUUID();
    focusKey.current = key;
    edit([
      ...rows.slice(0, after + 1),
      { ...row, key },
      ...rows.slice(after + 1),
    ]);
  }
  function remove(key: string) {
    edit(rows.filter((r) => r.key !== key));
    addRef.current?.focus();
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const input = rows.map(toInput);
    const parsed = parseHours(input);
    if (!parsed.ok) {
      setErrors(
        Object.fromEntries(
          Object.entries(parsed.errors).map(([i, v]) => [
            rows[Number(i)].key,
            v,
          ]),
        ),
      );
      setResult({ status: 'error', message: parsed.message });
      requestAnimationFrame(() => focusFirstInvalid(formRef.current));
      return;
    }
    setErrors({});
    const at = edits.current;
    startSave(async () => {
      const r = await saveHours(locationId, input);
      setResult(r);
      if (r.status === 'saved' && edits.current === at) setDirty(false);
    });
  }

  const full = rows.length >= HOURS_LIMITS.rows;

  return (
    <form
      ref={formRef}
      onSubmit={submit}
      noValidate
      className="flex flex-col gap-4"
    >
      <div className="flex flex-col gap-1">
        <h2 className="text-lg font-semibold">Hours</h2>
        <p className="text-sm text-muted-foreground">
          When the public can visit, in Cleveland time. Add one row per day.
          Visitors see whether it&rsquo;s open and can filter by &ldquo;Open
          today&rdquo;. Seasons end on their last day, so update the dates each
          year.
        </p>
      </div>

      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">No hours listed.</p>
      ) : (
        <ul className="flex list-none flex-col gap-4 p-0">
          {rows.map((row, i) => (
            <HoursRowFields
              key={row.key}
              row={row}
              errors={errors[row.key] ?? {}}
              onChange={(p) => patch(row.key, p)}
              onCopy={() =>
                insert(i, { ...row, day_of_week: (row.day_of_week + 1) % 7 })
              }
              canCopy={!full}
              onRemove={() => remove(row.key)}
            />
          ))}
        </ul>
      )}

      <div>
        <Button
          ref={addRef}
          type="button"
          variant="outline"
          onClick={() => insert(rows.length - 1, NEW_ROW)}
          disabled={full}
        >
          <Plus aria-hidden className="size-4" />
          Add hours
        </Button>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending}>
          {pending ? 'Saving…' : 'Save hours'}
        </Button>
        <FormStatus
          tone={result?.status === 'saved' ? 'success' : 'error'}
          className="flex-1"
        >
          {result?.status === 'saved' ? (
            <>
              {result.message}{' '}
              <Link href={`/locations/${locationId}`} className="link">
                View
              </Link>
            </>
          ) : (
            result?.message
          )}
        </FormStatus>
      </div>
    </form>
  );
}

function HoursRowFields({
  row,
  errors,
  onChange,
  onCopy,
  canCopy,
  onRemove,
}: {
  row: Row;
  errors: HoursErrors;
  onChange: (p: Partial<Row>) => void;
  onCopy: () => void;
  canCopy: boolean;
  onRemove: () => void;
}) {
  const id = `hours-${row.key}`;
  const day = WEEKDAYS_LONG[row.day_of_week];
  const aria = (f: keyof HoursErrors) => ({
    'aria-invalid': errors[f] ? true : undefined,
    'aria-describedby': errors[f] ? `${id}-${f}-error` : undefined,
  });
  const error = (f: keyof HoursErrors) => (
    <FieldError id={`${id}-${f}-error`}>{errors[f]}</FieldError>
  );
  const time = (f: 'opens_at' | 'closes_at', label: string) => (
    <div className="flex flex-col gap-1">
      <Label htmlFor={`${id}-${f}`}>{label}</Label>
      <select
        id={`${id}-${f}`}
        value={row[f]}
        onChange={(e) => onChange({ [f]: e.target.value })}
        className={fieldClass}
        {...aria(f)}
      >
        {timeOptions(row[f]).map((t) => (
          <option key={t} value={t}>
            {formatTime(t)}
          </option>
        ))}
      </select>
      {error(f)}
    </div>
  );
  const season = (f: 'season_start' | 'season_end', label: string) => (
    <div className="flex flex-col gap-1">
      <Label htmlFor={`${id}-${f}`}>{label}</Label>
      <DatePicker
        id={`${id}-${f}`}
        value={row[f]}
        min={f === 'season_end' ? row.season_start || undefined : undefined}
        onChange={(d) => onChange({ [f]: d })}
        invalid={Boolean(errors[f])}
        describedBy={errors[f] ? `${id}-${f}-error` : undefined}
      />
      {error(f)}
    </div>
  );

  return (
    <li
      role="group"
      aria-label={`${day} hours`}
      className="flex flex-col gap-3 rounded-lg border border-border p-4"
    >
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <div className="col-span-2 flex flex-col gap-1 sm:col-span-1">
          <Label htmlFor={`${id}-day`}>Day</Label>
          <select
            id={`${id}-day`}
            value={row.day_of_week}
            onChange={(e) => onChange({ day_of_week: Number(e.target.value) })}
            className={fieldClass}
            {...aria('day_of_week')}
          >
            {WEEKDAYS_LONG.map((d, n) => (
              <option key={d} value={n}>
                {d}
              </option>
            ))}
          </select>
          {error('day_of_week')}
        </div>
        {time('opens_at', 'Opens')}
        {time('closes_at', 'Closes')}
      </div>

      <label
        htmlFor={`${id}-seasonal`}
        className="inline-flex min-h-11 items-center gap-3 self-start text-sm"
      >
        <input
          id={`${id}-seasonal`}
          type="checkbox"
          checked={row.seasonal}
          onChange={(e) => onChange({ seasonal: e.target.checked })}
          className="size-5 accent-brand"
        />
        Only part of the year
      </label>
      {row.seasonal && (
        <div className="grid gap-3 sm:grid-cols-2">
          {season('season_start', 'First day')}
          {season('season_end', 'Last day')}
        </div>
      )}

      <div className="flex flex-col gap-1">
        <Label htmlFor={`${id}-notes`}>Notes</Label>
        <Input
          id={`${id}-notes`}
          value={row.notes}
          onChange={(e) => onChange({ notes: e.target.value })}
          maxLength={HOURS_LIMITS.notes}
          placeholder="e.g. Closed July 4"
          autoComplete="off"
          {...aria('notes')}
        />
        {error('notes')}
      </div>

      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          onClick={onCopy}
          disabled={!canCopy}
          aria-label={`Copy ${day} hours`}
        >
          <Copy aria-hidden className="size-4" />
          Copy
        </Button>
        {/* No confirm: nothing is deleted until Save. */}
        <Button
          type="button"
          variant="outline"
          onClick={onRemove}
          aria-label={`Remove ${day} hours`}
        >
          <Trash2 aria-hidden className="size-4" />
          Remove
        </Button>
      </div>
    </li>
  );
}
