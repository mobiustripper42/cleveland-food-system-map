/**
 * JSON for an inline `<script type="application/ld+json">`: nothing in it can
 * close the tag or break out. The Next docs recipe
 * (node_modules/next/dist/docs/01-app/02-guides/json-ld.md) — note the double
 * backslash: with one, the escape is just a literal '<' and escapes nothing.
 */
export function jsonLdHtml(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}
