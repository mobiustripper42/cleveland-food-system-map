import { useMemo, useSyncExternalStore } from 'react';
import { isoToLocalInput } from '@/lib/events';
import type { HoursNow } from '@/lib/hours';

// One clock for every subscriber (a list shows ~100 statuses).
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | undefined;
let minute = -1;
let value = '';

/** 'YYYY-MM-DDTHH:mm' in Cleveland, recomputed once a minute. */
function read() {
  const m = Math.floor(Date.now() / 60_000);
  if (m !== minute) {
    minute = m;
    value = isoToLocalInput(new Date(m * 60_000).toISOString());
  }
  return value;
}

const notify = () => listeners.forEach((l) => l());

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  if (listeners.size === 1) {
    timer = setInterval(notify, 15_000);
    // Background tabs throttle timers: catch up on return.
    document.addEventListener('visibilitychange', notify);
  }
  return () => {
    listeners.delete(onChange);
    if (!listeners.size) {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', notify);
    }
  };
}

/**
 * The current Cleveland day and time, whatever the viewer's zone. Null during
 * SSR and hydration: pages are prerendered and cached, so the server's "now"
 * would be stale.
 */
export function useClevelandNow(): HoursNow | null {
  const now = useSyncExternalStore(subscribe, read, () => null);
  return useMemo(
    () => (now ? { day: now.slice(0, 10), time: now.slice(11) } : null),
    [now],
  );
}
