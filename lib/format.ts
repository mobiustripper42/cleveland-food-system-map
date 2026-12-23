/** Display formatters for location data. Client + server safe. */
import { clevelandDay, EVENT_TIME_ZONE } from '@/lib/events';
import type { Location, MarketSchedule } from '@/lib/types';

/** Indexed by `day_of_week` (0 = Sunday). */
export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const WEEKDAYS_LONG = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

// 'HH:MM:SS' → '8 AM' / '12:30 PM'
export function formatTime(t: string): string {
  const [h, m] = t.split(':').map(Number);
  const suffix = h < 12 ? 'AM' : 'PM';
  const hour = h % 12 || 12;
  return m
    ? `${hour}:${String(m).padStart(2, '0')} ${suffix}`
    : `${hour} ${suffix}`;
}

// 'YYYY-MM-DD' → 'Jun 7'. UTC so the date doesn't shift with the viewer's zone.
export function formatDate(d: string): string {
  return new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

/** '1998' → '1998', '1998-05' → 'May 1998', '1998-05-04' → 'May 4, 1998'. */
export function formatEstablished(v: string): string {
  const parts = v.split('-');
  const [y, m = '01', d = '01'] = parts;
  return new Date(`${y}-${m}-${d}T00:00:00Z`).toLocaleDateString('en-US', {
    year: 'numeric',
    month: parts.length > 1 ? 'long' : undefined,
    day: parts.length > 2 ? 'numeric' : undefined,
    timeZone: 'UTC',
  });
}

/** 'Sat 8 AM–12 PM (Jun 7 – Oct 25) · notes' */
export function formatSchedule(s: MarketSchedule): string {
  const hours = `${WEEKDAYS[s.day_of_week]} ${formatTime(s.opens_at)}–${formatTime(s.closes_at)}`;
  const season =
    s.season_start && s.season_end
      ? ` (${formatDate(s.season_start)} – ${formatDate(s.season_end)})`
      : '';
  return hours + season + (s.notes ? ` · ${s.notes}` : '');
}

/** 'Sat 8 AM–12 PM' — hours only, for compact cards. */
export function formatScheduleShort(s: MarketSchedule): string {
  return `${WEEKDAYS[s.day_of_week]} ${formatTime(s.opens_at)}–${formatTime(s.closes_at)}`;
}

// Import stores '2162834400' or '2162834400 x2705'.
export function formatPhone(phone: string): string {
  const [digits, ext] = phone.split(' x');
  const m = digits.match(/^(\d{3})(\d{3})(\d{4})$/);
  const base = m ? `(${m[1]}) ${m[2]}-${m[3]}` : digits;
  return ext ? `${base} ext. ${ext}` : base;
}

// Google Maps' cross-platform URL: opens the app on phones, the site elsewhere.
// Coordinates are exact; fall back to the address for markets without them.
export function directionsUrl(location: Location): string | null {
  const destination =
    location.lat !== null && location.lng !== null
      ? `${location.lat},${location.lng}`
      : location.address;
  if (!destination) return null;
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}`;
}

const eventDay = new Intl.DateTimeFormat('en-US', {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  timeZone: EVENT_TIME_ZONE,
});
const eventDayYear = new Intl.DateTimeFormat('en-US', {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: EVENT_TIME_ZONE,
});
const eventClock = new Intl.DateTimeFormat('en-US', {
  hour: 'numeric',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: EVENT_TIME_ZONE,
});

/** ISO instant → '9 AM' / '12:30 PM' in Cleveland. */
function eventTime(iso: string): string {
  return formatTime(eventClock.format(new Date(iso)));
}

/**
 * 'Sat, Jun 7 · 9 AM–12 PM', or 'Sat, Jun 7, 9 AM – Sun, Jun 8, 5 PM' across
 * days; `withYear` adds the year. Cleveland time throughout.
 */
export function formatEventWhen(
  starts: string,
  ends: string,
  withYear = false,
): string {
  const fmt = withYear ? eventDayYear : eventDay;
  const day = (iso: string) => fmt.format(new Date(iso));
  if (clevelandDay(starts) === clevelandDay(ends)) {
    const time =
      starts === ends
        ? eventTime(starts)
        : `${eventTime(starts)}–${eventTime(ends)}`;
    return `${day(starts)} · ${time}`;
  }
  return `${day(starts)}, ${eventTime(starts)} – ${day(ends)}, ${eventTime(ends)}`;
}

const eventMonth = new Intl.DateTimeFormat('en-US', {
  month: 'long',
  year: 'numeric',
  timeZone: EVENT_TIME_ZONE,
});

/** 'June 2026' for the Cleveland month an instant falls in. */
export function formatEventMonth(iso: string): string {
  return eventMonth.format(new Date(iso));
}
