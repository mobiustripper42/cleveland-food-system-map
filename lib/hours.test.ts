import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  hoursJsonLd,
  hoursStatus,
  type HoursRow,
  isOpenToday,
  parseHours,
} from './hours.ts';

// 2027-06-05 is a Saturday.
const sat: HoursRow = {
  day_of_week: 6,
  opens_at: '09:00:00',
  closes_at: '13:00:00',
  season_start: '2027-06-05',
  season_end: '2027-10-30',
};
const wed: HoursRow = {
  ...sat,
  day_of_week: 3,
  opens_at: '16:00:00',
  closes_at: '19:00:00',
};
const at = (day: string, time: string) => ({ day, time });

test('no rows is unknown, never closed or open', () => {
  assert.deepEqual(hoursStatus([], at('2027-06-05', '10:00')), {
    kind: 'unknown',
  });
  assert.equal(isOpenToday([], at('2027-06-05', '10:00')), false);
});

test('opening is inclusive, closing exclusive', () => {
  const kind = (t: string) => hoursStatus([sat], at('2027-06-05', t)).kind;
  assert.equal(kind('08:59'), 'later-today');
  assert.equal(kind('09:00'), 'open-now');
  assert.equal(kind('12:59'), 'open-now');
  assert.equal(kind('13:00'), 'closed-today');
});

test('first and last season days count', () => {
  const kind = (d: string) => hoursStatus([sat], at(d, '10:00')).kind;
  assert.equal(kind('2027-06-05'), 'open-now');
  assert.equal(kind('2027-10-30'), 'open-now');
});

test('before the season, and after the last one', () => {
  assert.deepEqual(hoursStatus([sat], at('2027-05-29', '10:00')), {
    kind: 'out-of-season',
    starts: '2027-06-05',
  });
  assert.deepEqual(hoursStatus([sat], at('2027-10-31', '10:00')), {
    kind: 'season-ended',
    ended: '2027-10-30',
  });
});

test('names the next opening', () => {
  assert.deepEqual(hoursStatus([sat, wed], at('2027-06-05', '14:00')), {
    kind: 'closed-today',
    next: { inDays: 4, weekday: 3, opens: '16:00:00' },
  });
  // The last Saturday of the season: nothing follows.
  assert.deepEqual(hoursStatus([sat], at('2027-10-30', '14:00')), {
    kind: 'closed-today',
    next: null,
  });
});

test('two rows in one day', () => {
  const pm = { ...sat, opens_at: '15:00:00', closes_at: '18:00:00' };
  const s = (t: string) => hoursStatus([pm, sat], at('2027-06-05', t));
  assert.deepEqual(s('14:00'), { kind: 'later-today', opens: '15:00:00' });
  assert.deepEqual(s('16:00'), { kind: 'open-now', closes: '18:00:00' });
});

test('year-round rows have no season', () => {
  const all = { ...sat, season_start: null, season_end: null };
  assert.equal(hoursStatus([all], at('2027-01-02', '10:00')).kind, 'open-now');
});

const input = {
  day_of_week: 6,
  opens_at: '09:00',
  closes_at: '13:00',
  season_start: null,
  season_end: null,
  notes: ' ',
};

test('parseHours normalizes blanks', () => {
  assert.deepEqual(parseHours([input]), {
    ok: true,
    rows: [{ ...input, notes: null }],
  });
  assert.deepEqual(parseHours([]), { ok: true, rows: [] });
});

test('parseHours rejects bad rows', () => {
  const errs = (o: object) => {
    const r = parseHours([{ ...input, ...o }]);
    return r.ok ? [] : Object.keys(r.errors[0]);
  };
  assert.deepEqual(errs({ day_of_week: 7 }), ['day_of_week']);
  assert.deepEqual(errs({ day_of_week: null }), ['day_of_week']);
  assert.deepEqual(errs({ closes_at: '09:00' }), ['closes_at']);
  assert.deepEqual(errs({ opens_at: '25:00' }), ['opens_at']);
  // "Only part of the year" ticked, no dates: not silently year-round.
  assert.deepEqual(errs({ season_start: '', season_end: '' }), [
    'season_start',
    'season_end',
  ]);
  assert.deepEqual(errs({ season_start: '2027-06-05' }), ['season_end']);
  assert.deepEqual(errs({ season_end: '2027-06-05' }), ['season_start']);
  assert.deepEqual(
    errs({ season_start: '2027-02-30', season_end: '2027-06-05' }),
    ['season_start'],
  );
  assert.deepEqual(
    errs({ season_start: '2027-06-05', season_end: '2027-06-01' }),
    ['season_end'],
  );
  assert.deepEqual(errs({ notes: 'x'.repeat(201) }), ['notes']);
  assert.equal(parseHours('nope').ok, false);
  assert.equal(parseHours([null]).ok, false);
  assert.equal(parseHours(Array(22).fill(input)).ok, false);
});

test('parseHours rejects overlaps, allows back-to-back and separate seasons', () => {
  assert.equal(parseHours([input, input]).ok, false);
  assert.equal(parseHours([input, { ...input, day_of_week: 3 }]).ok, true);
  assert.equal(
    parseHours([input, { ...input, opens_at: '13:00', closes_at: '15:00' }]).ok,
    true,
  );
  const summer = {
    ...input,
    season_start: '2027-06-01',
    season_end: '2027-08-31',
  };
  const fall = {
    ...input,
    season_start: '2027-09-01',
    season_end: '2027-10-31',
  };
  assert.equal(parseHours([summer, fall]).ok, true);
});

test('JSON-LD', () => {
  assert.equal(hoursJsonLd([]), undefined);
  assert.deepEqual(hoursJsonLd([sat])![0], {
    '@type': 'OpeningHoursSpecification',
    dayOfWeek: 'https://schema.org/Saturday',
    opens: '09:00',
    closes: '13:00',
    validFrom: '2027-06-05',
    validThrough: '2027-10-30',
  });
});
