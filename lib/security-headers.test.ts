import assert from 'node:assert/strict';
import { test } from 'node:test';
import { securityHeaders } from './security-headers.ts';

const env = {
  R2_PUBLIC_BASE_URL: 'https://pub-1.r2.dev/',
  R2_ACCOUNT_ID: 'acct',
};
const get = (e: typeof env | object, dev: boolean, key: string) =>
  securityHeaders(e, { dev }).find((h) => h.key === key)?.value;
const REPORT = 'Content-Security-Policy-Report-Only';

test('the enforced policy has nothing that can break a page', () => {
  assert.equal(
    get(env, false, 'Content-Security-Policy'),
    "frame-ancestors 'none'; base-uri 'self'; object-src 'none'",
  );
});

test('the report-only policy allows the file and upload hosts', () => {
  const csp = get(env, false, REPORT)!;
  assert.match(
    csp,
    /img-src 'self' data: https:\/\/tile\.openstreetmap\.org https:\/\/pub-1\.r2\.dev;/,
  );
  assert.match(
    csp,
    /connect-src 'self' https:\/\/acct\.r2\.cloudflarestorage\.com;/,
  );
});

test('missing R2 settings leave no stray values', () => {
  const csp = get({}, false, REPORT)!;
  assert.doesNotMatch(csp, /undefined|false| {2}/);
  assert.match(csp, /connect-src 'self';/);
});

test('dev only: eval; production only: HSTS', () => {
  assert.match(get(env, true, REPORT)!, /'unsafe-eval'/);
  assert.doesNotMatch(get(env, false, REPORT)!, /'unsafe-eval'/);
  assert.equal(get(env, true, 'Strict-Transport-Security'), undefined);
  assert.ok(get(env, false, 'Strict-Transport-Security'));
});
