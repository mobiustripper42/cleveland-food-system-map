/**
 * Open hours (`market_schedules`): status at a moment, form validation, and
 * JSON-LD. Pure, with no runtime imports, so `npm test` runs it under plain
 * Node. The caller supplies the time, in Cleveland (hooks/use-cleveland-now).
 *
 * No rows means unknown, never "closed".
 */

/** A schedule row; times are 'HH:MM' or Postgres' 'HH:MM:SS'. */
export type HoursRow = {
  day_of_week: number;
  opens_at: string;
  closes_at: string;
  season_start: string | null;
  season_end: string | null;
};

/** Cleveland wall clock: 'YYYY-MM-DD' and 'HH:MM'. */
export type HoursNow = { day: string; time: string };

export type HoursStatus =
  | { kind: 'unknown' }
  | { kind: 'open-now'; closes: string }
  | { kind: 'later-today'; opens: string }
  /** Not open (again) today. `next` is within a week; null = none listed. */
  | {
      kind: 'closed-today';
      next: { inDays: number; weekday: number; opens: string } | null;
    }
  /** Every season is past or yet to start. `starts` = the next one. */
  | { kind: 'out-of-season'; starts: string }
  | { kind: 'season-ended'; ended: string };

const DAY_MS = 86_400_000;
const hm = (t: string) => t.slice(0, 5);

function dayMs(day: string) {
  const [y, m, d] = day.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}
const addDays = (day: string, n: number) =>
  new Date(dayMs(day) + n * DAY_MS).toISOString().slice(0, 10);
const weekdayOf = (day: string) => new Date(dayMs(day)).getUTCDay();

/** Season ends are inclusive; no season = year-round. */
const inSeason = (r: HoursRow, day: string) =>
  (!r.season_start || r.season_start <= day) &&
  (!r.season_end || day <= r.season_end);

/** Rows that apply on `day`, earliest opening first. */
const rowsOn = <T extends HoursRow>(rows: T[], day: string) =>
  rows
    .filter((r) => r.day_of_week === weekdayOf(day) && inSeason(r, day))
    .sort((a, b) => a.opens_at.localeCompare(b.opens_at));

export function hoursStatus(rows: HoursRow[], now: HoursNow): HoursStatus {
  if (!rows.length) return { kind: 'unknown' };

  const today = rowsOn(rows, now.day);
  // Closing time is exclusive: at 1 PM, "until 1 PM" is over.
  const open = today.filter(
    (r) => hm(r.opens_at) <= now.time && now.time < hm(r.closes_at),
  );
  if (open.length) {
    return {
      kind: 'open-now',
      closes: open
        .map((r) => r.closes_at)
        .sort()
        .at(-1)!,
    };
  }
  const later = today.find((r) => now.time < hm(r.opens_at));
  if (later) return { kind: 'later-today', opens: later.opens_at };

  if (!rows.some((r) => inSeason(r, now.day))) {
    const starts = rows
      .flatMap((r) =>
        r.season_start && r.season_start > now.day ? [r.season_start] : [],
      )
      .sort()[0];
    if (starts) return { kind: 'out-of-season', starts };
    const ended = rows
      .flatMap((r) => r.season_end ?? [])
      .sort()
      .at(-1)!;
    return { kind: 'season-ended', ended };
  }

  for (let inDays = 1; inDays <= 7; inDays++) {
    const day = addDays(now.day, inDays);
    const [first] = rowsOn(rows, day);
    if (first) {
      const next = { inDays, weekday: weekdayOf(day), opens: first.opens_at };
      return { kind: 'closed-today', next };
    }
  }
  return { kind: 'closed-today', next: null };
}

/** Open now or later today: what the "Open today" filter keeps. */
export function isOpenToday(rows: HoursRow[], now: HoursNow): boolean {
  const { kind } = hoursStatus(rows, now);
  return kind === 'open-now' || kind === 'later-today';
}

export const HOURS_LIMITS = { rows: 21, notes: 200 } as const;

export type HoursInput = HoursRow & { notes: string | null };
export type HoursField = keyof HoursInput;
export type HoursErrors = Partial<Record<HoursField, string>>;

export type HoursParseResult =
  | { ok: true; rows: HoursInput[] }
  /** `errors` is keyed by row index. */
  | { ok: false; message: string; errors: Record<number, HoursErrors> };

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

function isDay(v: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const ms = dayMs(v);
  return !Number.isNaN(ms) && new Date(ms).toISOString().slice(0, 10) === v;
}

const overlaps = (a: HoursInput, b: HoursInput) =>
  a.day_of_week === b.day_of_week &&
  a.opens_at < b.closes_at &&
  b.opens_at < a.closes_at &&
  (!a.season_start || !b.season_end || a.season_start <= b.season_end) &&
  (!b.season_start || !a.season_end || b.season_start <= a.season_end);

/**
 * Validates the Hours form's rows, on the client and again on the server
 * (`input` is untrusted there). Mirrors the DB checks on `market_schedules`.
 */
export function parseHours(input: unknown): HoursParseResult {
  if (!Array.isArray(input)) {
    return { ok: false, message: 'Nothing to save.', errors: {} };
  }
  if (input.length > HOURS_LIMITS.rows) {
    return {
      ok: false,
      message: `Max ${HOURS_LIMITS.rows} rows.`,
      errors: {},
    };
  }
  const errors: Record<number, HoursErrors> = {};
  const rows = input.map((raw: unknown, i): HoursInput => {
    const r = (raw && typeof raw === 'object' ? raw : {}) as Record<
      string,
      unknown
    >;
    const str = (k: HoursField) =>
      typeof r[k] === 'string' ? (r[k] as string).trim() : '';
    const e: HoursErrors = {};

    const day_of_week = Number(r.day_of_week);
    if (
      typeof r.day_of_week !== 'number' ||
      !Number.isInteger(day_of_week) ||
      day_of_week < 0 ||
      day_of_week > 6
    ) {
      e.day_of_week = 'Pick a day.';
    }
    const opens_at = hm(str('opens_at'));
    const closes_at = hm(str('closes_at'));
    if (!TIME.test(opens_at)) e.opens_at = 'Pick a time.';
    if (!TIME.test(closes_at)) e.closes_at = 'Pick a time.';
    else if (!e.opens_at && closes_at <= opens_at) {
      e.closes_at = 'Must be after opening.';
    }

    // Null dates = year-round. A blank string is a season missing its dates:
    // an error, or it would quietly save as year-round.
    const seasonal = r.season_start != null || r.season_end != null;
    const season_start = seasonal ? str('season_start') : null;
    const season_end = seasonal ? str('season_end') : null;
    if (season_start !== null && !isDay(season_start)) {
      e.season_start = 'Pick the first day.';
    }
    if (season_end !== null && !isDay(season_end)) {
      e.season_end = 'Pick the last day.';
    } else if (season_start && season_end && season_end < season_start) {
      e.season_end = 'Must be after the first day.';
    }

    const notes = str('notes') || null;
    if (notes && notes.length > HOURS_LIMITS.notes) {
      e.notes = `Max ${HOURS_LIMITS.notes} characters.`;
    }
    if (Object.keys(e).length) errors[i] = e;
    return {
      day_of_week,
      opens_at,
      closes_at,
      season_start,
      season_end,
      notes,
    };
  });

  // Typically a copied row whose day wasn't changed.
  rows.forEach((row, i) => {
    if (errors[i]) return;
    if (rows.some((other, j) => j < i && !errors[j] && overlaps(row, other))) {
      errors[i] = { day_of_week: 'Overlaps another row for this day.' };
    }
  });

  if (Object.keys(errors).length) {
    return { ok: false, message: 'Fix the highlighted fields.', errors };
  }
  return { ok: true, rows };
}

const SCHEMA_DAYS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

/** schema.org OpeningHoursSpecification, or undefined when none are listed. */
export function hoursJsonLd(rows: HoursRow[]) {
  if (!rows.length) return undefined;
  return rows.map((r) => ({
    '@type': 'OpeningHoursSpecification',
    dayOfWeek: `https://schema.org/${SCHEMA_DAYS[r.day_of_week]}`,
    opens: hm(r.opens_at),
    closes: hm(r.closes_at),
    validFrom: r.season_start ?? undefined,
    validThrough: r.season_end ?? undefined,
  }));
}
