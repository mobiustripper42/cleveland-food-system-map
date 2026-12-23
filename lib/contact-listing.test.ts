import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type ExposureFlags, newlyExposed } from './contact-listing.ts';

const off: ExposureFlags = {
  public_name: null,
  show_name: false,
  show_email: false,
  show_phone: false,
};
const all = { ...off, show_name: true, show_email: true, show_phone: true };

test('a new listing exposes everything it shows', () => {
  assert.deepEqual(newlyExposed(null, all), ['name', 'email', 'phone']);
  assert.deepEqual(newlyExposed(null, off), []);
});

test('flags already on, or turned off, expose nothing new', () => {
  assert.deepEqual(newlyExposed(all, all), []);
  assert.deepEqual(newlyExposed(all, off), []);
  assert.deepEqual(newlyExposed({ ...off, show_email: true }, all), [
    'name',
    'phone',
  ]);
});

test('a "Show as" name hides the real one; clearing it exposes it', () => {
  const alias = { ...off, show_name: true, public_name: 'Garden team' };
  assert.deepEqual(newlyExposed(off, alias), []);
  assert.deepEqual(newlyExposed(alias, { ...alias, public_name: null }), [
    'name',
  ]);
  assert.deepEqual(newlyExposed(alias, { ...alias, public_name: ' ' }), [
    'name',
  ]);
});
