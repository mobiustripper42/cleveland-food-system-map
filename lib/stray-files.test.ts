import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findStrays, STRAY_AGE_MS } from './stray-files.ts';

const now = Date.parse('2027-06-05T12:00:00Z');
const old = now - STRAY_AGE_MS - 1;
const at = (lastModified: number, ...keys: string[]) =>
  keys.map((key) => ({ key, lastModified }));

const live = [
  'locations/a/files/1.webp',
  'locations/a/files/1-thumb.webp',
  'locations/b/profile/2.jpg',
];

test('only old, unused files are strays', () => {
  const objects = [
    ...at(old, ...live, 'locations/a/files/gone.pdf'),
    ...at(now - 60_000, 'locations/a/files/uploading.pdf'),
  ];
  assert.deepEqual(findStrays(objects, live, now), {
    ok: true,
    strays: ['locations/a/files/gone.pdf'],
  });
});

test('nothing to do', () => {
  assert.deepEqual(findStrays(at(old, ...live), live, now), {
    ok: true,
    strays: [],
  });
  assert.deepEqual(findStrays([], [], now), { ok: true, strays: [] });
  assert.deepEqual(findStrays([], live, now), { ok: true, strays: [] });
});

test('refuses a bucket and database that do not match', () => {
  const other = at(old, 'locations/x/files/1.webp', 'locations/y/files/2.webp');
  assert.equal(findStrays(other, live, now).ok, false);
  // An empty database makes every file look unused.
  assert.equal(findStrays(other, [], now).ok, false);
  // One of three found is still a mismatch; two of three is just lost files.
  assert.equal(findStrays(at(old, live[0]!), live, now).ok, false);
  assert.equal(findStrays(at(old, live[0]!, live[1]!), live, now).ok, true);
});
