/**
 * Attributes for a link in a site section (lib/rich-text.ts). Any `target` but
 * `_blank` is dropped: a named one opens a new tab too, and without `noopener`
 * that page could redirect the one it came from. Pure.
 */
export function sectionLinkAttribs(
  attribs: Record<string, string>,
): Record<string, string> {
  const rest = { ...attribs };
  delete rest.target;
  delete rest.rel;
  return attribs.target?.trim().toLowerCase() === '_blank'
    ? { ...rest, target: '_blank', rel: 'noopener noreferrer' }
    : rest;
}
