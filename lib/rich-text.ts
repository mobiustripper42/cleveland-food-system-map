import 'server-only';
import sanitizeHtml from 'sanitize-html';

// Editor-authored HTML. Editors are trusted, but accounts get phished: no
// scripts, iframes, styles, event handlers, or editor-chosen classes (styling
// stays ours, see .rich-text in globals.css). Sanitized on save and again on
// render.

/** Hostname (and its subdomains) → icon class, see .link-icon-* in globals.css. */
const LINK_ICONS: [hosts: string[], icon: string][] = [
  [['facebook.com', 'fb.com', 'fb.me'], 'facebook'],
  [['instagram.com', 'instagr.am'], 'instagram'],
];
const LINK_ICON_CLASSES = [...LINK_ICONS.map(([, i]) => i), 'web'].map(
  (i) => `link-icon-${i}`,
);

/** Icon class for a link target, or null (mailto, unparseable). */
function linkIcon(href: string | undefined): string | null {
  let host: string;
  try {
    const url = new URL(href ?? '');
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    host = url.hostname.toLowerCase();
  } catch {
    return null;
  }
  const match = LINK_ICONS.find(([hosts]) =>
    hosts.some((h) => host === h || host.endsWith(`.${h}`)),
  );
  return `link-icon-${match?.[1] ?? 'web'}`;
}

/**
 * Every link opens in a new tab, without an opener or referrer, and gets an
 * icon class from its target. Any class the editor sent is replaced.
 */
const socialLink: sanitizeHtml.Transformer = (tagName, attribs) => {
  const rest = { ...attribs };
  delete rest.class;
  // Repair "https://https://…" (pasted after a typed prefix).
  if (rest.href) {
    rest.href = rest.href.replace(/^(?:https?:\/\/)+(?=https?:\/\/)/i, '');
  }
  const icon = linkIcon(rest.href);
  return {
    tagName,
    attribs: {
      ...rest,
      target: '_blank',
      rel: 'noopener noreferrer',
      ...(icon && { class: icon }),
    },
  };
};

const PROFILES = {
  /** site_sections: page-level copy, may carry headings and images. */
  section: {
    allowedTags: [
      'p',
      'h2',
      'h3',
      'h4',
      'strong',
      'em',
      'b',
      'i',
      'u',
      'a',
      'ul',
      'ol',
      'li',
      'br',
      'hr',
      'img',
      'blockquote',
      'span',
      'div',
    ],
    allowedAttributes: {
      a: ['href', 'title', 'target', 'rel'],
      img: ['src', 'alt', 'width', 'height'],
    },
    allowedSchemes: ['http', 'https', 'mailto', 'tel'],
    allowedSchemesByTag: { img: ['https'] },
    allowProtocolRelative: false,
    transformTags: {
      a: (tagName, attribs) => ({
        tagName,
        attribs:
          attribs.target === '_blank'
            ? { ...attribs, rel: 'noopener noreferrer' }
            : attribs,
      }),
    },
  },
  /**
   * A field inside a location's details (social media links). No headings —
   * they'd break the panel/page outline — and no images.
   */
  location: {
    allowedTags: ['p', 'br', 'strong', 'em', 'b', 'i', 'a', 'ul', 'ol', 'li'],
    allowedAttributes: { a: ['href', 'target', 'rel', 'class'] },
    // Only the icon classes socialLink sets.
    allowedClasses: { a: LINK_ICON_CLASSES },
    allowedSchemes: ['http', 'https', 'mailto'],
    allowProtocolRelative: false,
    transformTags: { a: socialLink },
  },
} satisfies Record<string, sanitizeHtml.IOptions>;

export type RichTextProfile = keyof typeof PROFILES;

/** Sanitized HTML, or '' when nothing allowed is left. */
export function sanitizeRichText(html: string, profile: RichTextProfile) {
  return sanitizeHtml(html, PROFILES[profile]).trim();
}

/**
 * Sanitized HTML for a nullable column, or null when it has no visible text
 * (an emptied editor still posts `<p><br></p>`).
 */
export function sanitizeRichTextOrNull(
  html: string | null | undefined,
  profile: RichTextProfile,
): string | null {
  if (!html) return null;
  const clean = sanitizeRichText(html, profile);
  const text = sanitizeHtml(clean, { allowedTags: [], allowedAttributes: {} })
    .replace(/&nbsp;|\s/g, '')
    .trim();
  return text ? clean : null;
}

/** http(s) link targets in already-sanitized HTML (e.g. JSON-LD sameAs). */
export function extractLinks(html: string | null | undefined): string[] {
  if (!html) return [];
  const urls = [...html.matchAll(/<a [^>]*href="(https?:\/\/[^"]+)"/g)].map(
    (m) => m[1]!.replace(/&amp;/g, '&'),
  );
  return [...new Set(urls)];
}

const PLATFORM_NAMES: Record<string, string> = {
  facebook: 'Facebook',
  instagram: 'Instagram',
};

const decode = (s: string) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
const escape = (s: string) =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/** "https://www.x.com/A/" → "x.com/A": a URL without the noise. */
const strip = (url: string) =>
  url
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/^www\./i, '')
    .replace(/\/+$/, '');
const bare = (url: string) => strip(url).toLowerCase();

/** The page name at the end of a profile URL, or null (e.g. profile.php?id=). */
function handle(href: string): string | null {
  try {
    const url = new URL(href);
    const last = url.pathname.split('/').filter(Boolean).pop();
    if (!last || last.includes('.')) return null;
    return decodeURIComponent(last);
  } catch {
    return null;
  }
}

/**
 * Display-only tidy-up of sanitized 'location' HTML: a link whose text is
 * just its own URL shows the page name instead — "RustBeltGardens" after the
 * Facebook icon, "example.org" for other sites. The platform is added as
 * screen-reader text, since the icon is decorative. Links with their own
 * wording are left alone. Never store the result (the editor would load it).
 */
export function shortenLinkText(html: string | null): string | null {
  if (!html) return html;
  return html.replace(
    /(<a [^>]*href="([^"]+)"[^>]*class="link-icon-([a-z]+)"[^>]*>)([^<]*)<\/a>/g,
    (whole, open: string, rawHref: string, icon: string, rawText: string) => {
      const href = decode(rawHref);
      if (bare(decode(rawText)) !== bare(href)) return whole;
      const platform = PLATFORM_NAMES[icon];
      if (!platform) return `${open}${escape(strip(href))}</a>`;
      const name = handle(href);
      if (!name) return whole;
      return `${open}<span class="sr-only">${platform}: </span>${escape(name)}</a>`;
    },
  );
}
