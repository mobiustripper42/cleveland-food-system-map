/**
 * Events: limits, form parsing, and Cleveland-time conversion for
 * `<input type="datetime-local">`. Times are stored as instants (timestamptz)
 * and always read and shown in Cleveland time, never the viewer's or the
 * server's zone. Client + server.
 */
import { CONTENT_MAX_HTML } from './content-sections';

export const EVENT_TIME_ZONE = 'America/New_York';

export const EVENT_LIMITS = {
  title: 120,
  description: CONTENT_MAX_HTML,
} as const;

const partsFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: EVENT_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

/** Wall-clock fields of instant `ms` in Cleveland. */
function wallClock(ms: number) {
  const p = Object.fromEntries(
    partsFormat.formatToParts(ms).map((x) => [x.type, x.value]),
  );
  return {
    y: Number(p.year),
    mo: Number(p.month),
    d: Number(p.day),
    h: Number(p.hour),
    mi: Number(p.minute),
    s: Number(p.second),
  };
}

/** Cleveland's UTC offset at instant `ms`, in ms (e.g. -4h in summer). */
function offsetAt(ms: number) {
  const w = wallClock(ms);
  return Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi, w.s) - (ms - (ms % 1000));
}

const LOCAL_INPUT = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

/**
 * 'YYYY-MM-DDTHH:mm' (Cleveland wall clock) → ISO instant, or null if
 * malformed. A time skipped by the spring-forward lands an hour later.
 */
export function localInputToIso(v: string): string | null {
  const m = LOCAL_INPUT.exec(v);
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59) return null;
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  const check = new Date(guess);
  if (check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) return null;
  const t1 = guess - offsetAt(guess);
  const t2 = guess - offsetAt(t1);
  // In the spring-forward gap neither round-trips; take the later instant.
  const t =
    isoToLocalInput(new Date(t2).toISOString()) === v ? t2 : Math.max(t1, t2);
  return new Date(t).toISOString();
}

const pad = (n: number) => String(n).padStart(2, '0');

/** ISO instant → 'YYYY-MM-DDTHH:mm' in Cleveland, for datetime-local. */
export function isoToLocalInput(iso: string): string {
  const w = wallClock(new Date(iso).getTime());
  return `${w.y}-${pad(w.mo)}-${pad(w.d)}T${pad(w.h)}:${pad(w.mi)}`;
}

/** 'YYYY-MM-DD' of an instant in Cleveland: the day it falls on there. */
export function clevelandDay(iso: string): string {
  return isoToLocalInput(iso).slice(0, 10);
}

export type EventField = 'title' | 'starts_at' | 'ends_at';

export type EventInput = {
  title: string;
  starts_at: string;
  ends_at: string;
};

export type EventParseResult =
  | { ok: true; data: EventInput }
  | { ok: false; errors: Partial<Record<EventField, string>> };

/** Title + times (the description is sanitized separately, server-side). */
export function parseEventForm(formData: FormData): EventParseResult {
  const errors: Partial<Record<EventField, string>> = {};
  const str = (f: string) => {
    const v = formData.get(f);
    return typeof v === 'string' ? v.trim() : '';
  };

  const title = str('title');
  if (!title) errors.title = 'Required.';
  else if (title.length > EVENT_LIMITS.title) {
    errors.title = `Max ${EVENT_LIMITS.title} characters.`;
  }

  const startRaw = str('starts_at');
  const starts_at = startRaw ? localInputToIso(startRaw) : null;
  if (!startRaw) errors.starts_at = 'Pick a date.';
  else if (!starts_at) errors.starts_at = 'Pick a date and time.';

  // Blank end = same as the start.
  const endRaw = str('ends_at');
  const ends_at = endRaw ? localInputToIso(endRaw) : starts_at;
  if (endRaw && !ends_at) errors.ends_at = 'Pick a date and time.';
  else if (starts_at && ends_at && ends_at < starts_at) {
    errors.ends_at = 'Must be after the start.';
  }

  if (Object.keys(errors).length || !starts_at || !ends_at) {
    return { ok: false, errors };
  }
  return { ok: true, data: { title, starts_at, ends_at } };
}

/** Where events can come from (events.source): typed in, or imported. */
export const EVENT_SOURCE_LABELS = {
  manual: 'Added here',
  eventbrite: 'Eventbrite',
} as const;

const EVENTBRITE_HOST = /(^|\.)eventbrite\.(com|ca|ie|de|fr|es|it|nl|be|pt|se|ch|at|co\.uk|co\.nz|com\.au|com\.br|com\.mx|com\.ar|com\.pe|co)$/i;

/**
 * The organizer id in an Eventbrite organizer page link
 * (`https://www.eventbrite.com/o/some-name-63210889423` or `/o/63210889423`),
 * or null for any other link. Its upcoming events can be imported.
 */
export function parseEventbriteOrganizer(url: string | null | undefined) {
  if (!url) return null;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (!EVENTBRITE_HOST.test(u.hostname)) return null;
  const m = /^\/o\/(?:[^/]*-)?(\d{6,20})\/?$/.exec(u.pathname);
  return m ? m[1] : null;
}
