import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import config from '../next.config.ts';

const REPORT = 'Content-Security-Policy-Report-Only';
const FILES = 'https://pub-1.r2.dev/';

/** The config's headers for every path, under these environment values. */
async function headers(env: Record<string, string | undefined>) {
  const all: Record<string, string | undefined> = {
    NODE_ENV: 'production',
    R2_PUBLIC_BASE_URL: undefined,
    R2_ACCOUNT_ID: undefined,
    ...env,
  };
  const before = { ...process.env };
  for (const [k, v] of Object.entries(all)) {
    if (v === undefined) delete process.env[k];
    else Object.assign(process.env, { [k]: v });
  }
  try {
    const [rule] = await config.headers!();
    assert.equal(rule!.source, '/:path*');
    return new Map(rule!.headers.map((h) => [h.key, h.value]));
  } finally {
    for (const k of Object.keys(all)) {
      if (before[k] === undefined) delete process.env[k];
      else Object.assign(process.env, { [k]: before[k] });
    }
  }
}

test('the config imports only types (SiteGround cannot load more)', () => {
  const source = readFileSync(
    new URL('../next.config.ts', import.meta.url),
    'utf8',
  );
  const code = source.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '');
  const imports = code.match(/^\s*(?:import|export\b.*\bfrom)\b.*$/gm) ?? [];
  assert.deepEqual(imports, ["import type { NextConfig } from 'next';"]);
  assert.doesNotMatch(code, /\brequire\(|\bimport\(/);
});

test('the enforced policy has nothing that can break a page', async () => {
  assert.equal(
    (await headers({})).get('Content-Security-Policy'),
    "frame-ancestors 'none'; base-uri 'self'; object-src 'none'",
  );
});

test('the report-only policy allows the file and upload hosts', async () => {
  const csp = (
    await headers({ R2_PUBLIC_BASE_URL: FILES, R2_ACCOUNT_ID: 'acct' })
  ).get(REPORT)!;
  assert.match(
    csp,
    /img-src 'self' data: https:\/\/tile\.openstreetmap\.org https:\/\/pub-1\.r2\.dev;/,
  );
  assert.match(
    csp,
    /connect-src 'self' https:\/\/acct\.r2\.cloudflarestorage\.com;/,
  );
});

test('missing R2 settings leave no stray values', async () => {
  const csp = (await headers({})).get(REPORT)!;
  assert.doesNotMatch(csp, /undefined|false| {2}/);
  assert.match(csp, /connect-src 'self';/);
});

test('dev only: eval; production only: HSTS', async () => {
  const dev = await headers({ NODE_ENV: 'development' });
  const prod = await headers({});
  assert.match(dev.get(REPORT)!, /'unsafe-eval'/);
  assert.doesNotMatch(prod.get(REPORT)!, /'unsafe-eval'/);
  assert.equal(dev.has('Strict-Transport-Security'), false);
  assert.ok(prod.has('Strict-Transport-Security'));
});
