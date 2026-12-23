import type { NextConfig } from 'next';
import { securityHeaders } from './lib/security-headers';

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
