import type { NextConfig } from 'next';

// Import only types here. A project file makes Next compile it with an extra
// loader, which fails in SiteGround's build (lib/next-config.test.ts checks).

/**
 * HTTP security headers for every response. The values are fixed at build time.
 *
 * Two policies on purpose. ENFORCED only has directives that can't break a
 * page. The full one is report-only: violations show in the browser console.
 * A new outside origin (tiles, uploads, embeds) must be added there.
 *
 * script-src allows inline scripts: Next needs them, and nonces don't work
 * with prerendered pages (Next's CSP guide). So the policy doesn't stop
 * injected inline script — sanitizing (lib/rich-text.ts) and jsonLdHtml do.
 */
const ENFORCED = "frame-ancestors 'none'; base-uri 'self'; object-src 'none'";

const TILES = 'https://tile.openstreetmap.org';

type Env = {
  R2_PUBLIC_BASE_URL?: string;
  R2_ACCOUNT_ID?: string;
};

function reportOnly(env: Env, dev: boolean): string {
  const files = env.R2_PUBLIC_BASE_URL
    ? new URL(env.R2_PUBLIC_BASE_URL).origin
    : '';
  // Presigned uploads go straight from the browser to R2 (lib/r2.ts).
  const uploads = env.R2_ACCOUNT_ID
    ? `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`
    : '';
  return [
    ["default-src 'self'"],
    ["script-src 'self' 'unsafe-inline'", dev && "'unsafe-eval'"],
    // Leaflet and React both set inline styles.
    ["style-src 'self' 'unsafe-inline'"],
    ["img-src 'self' data:", TILES, files],
    ["font-src 'self'"],
    ["connect-src 'self'", uploads, dev && 'ws:'],
    ["form-action 'self'"],
    [ENFORCED],
  ]
    .map((parts) => parts.filter(Boolean).join(' '))
    .join('; ');
}

function securityHeaders(
  env: Env,
  { dev }: { dev: boolean },
): { key: string; value: string }[] {
  return [
    { key: 'Content-Security-Policy', value: ENFORCED },
    {
      key: 'Content-Security-Policy-Report-Only',
      value: reportOnly(env, dev),
    },
    // frame-ancestors for browsers that don't know it.
    { key: 'X-Frame-Options', value: 'DENY' },
    { key: 'X-Content-Type-Options', value: 'nosniff' },
    // OpenStreetMap's tile policy requires a referrer: don't use no-referrer.
    { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    {
      key: 'Permissions-Policy',
      value: 'geolocation=(self), camera=(), microphone=(), payment=(), usb=()',
    },
    // This host only: other subdomains may not have HTTPS.
    ...(dev
      ? []
      : [{ key: 'Strict-Transport-Security', value: 'max-age=31536000' }]),
  ];
}

const nextConfig: NextConfig = {
  cacheComponents: true,
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: '/:path*',
        headers: securityHeaders(
          {
            R2_PUBLIC_BASE_URL: process.env.R2_PUBLIC_BASE_URL,
            R2_ACCOUNT_ID: process.env.R2_ACCOUNT_ID,
          },
          { dev: process.env.NODE_ENV === 'development' },
        ),
      },
    ];
  },
  // The map was /map before it became the home page; keep old links working.
  async redirects() {
    return [
      { source: '/map', destination: '/', permanent: true },
      // Add-location moved next to the list it adds to.
      {
        source: '/admin/locations/new',
        destination: '/locations/new',
        permanent: true,
      },
    ];
  },
};

export default nextConfig;
