/** Time-of-day choices for `<select>`s: every 15 minutes, 'HH:MM'. */
const pad = (n: number) => String(n).padStart(2, '0');

export const TIMES = Array.from(
  { length: 96 },
  (_, i) => `${pad(Math.floor(i / 4))}:${pad((i % 4) * 15)}`,
);

/** The grid plus a saved off-grid value (e.g. 9:10), in order. */
export function timeOptions(current: string) {
  return TIMES.includes(current) ? TIMES : [...TIMES, current].sort();
}
