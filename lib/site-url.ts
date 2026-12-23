// On Vercel, production resolves to the primary domain and previews to their
// deploy URL. Everywhere else BETTER_AUTH_URL is the origin (sign-in already
// requires it to be right). Needed at build time too: robots.txt is prerendered.
const vercelHost =
  process.env.VERCEL_ENV === 'production'
    ? process.env.VERCEL_PROJECT_PRODUCTION_URL
    : process.env.VERCEL_URL;

/** Absolute site origin, no trailing slash: https://clevelandfoodsystem.land */
export const SITE_URL = vercelHost
  ? `https://${vercelHost}`
  : new URL(process.env.BETTER_AUTH_URL || 'http://localhost:3000').origin;
