import 'server-only';
import sanitizeHtml from 'sanitize-html';
import { CONTENT_FONT_SIZES, DEFAULT_FONT_SIZE } from './content-sections';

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

// Location content (About, later History). Files are referenced by id, never
// by URL: `<img data-file-id>` and `<a data-file-id class="file-link">`. On
// save the id is checked against the location's library and any src/href is
// dropped; on render (and for the editor) sanitizeContent fills them in from
// the library, so a deleted file simply disappears and bucket keys never live
// in stored HTML.

const IMAGE_ALIGNS = ['left', 'center', 'right'] as const;
const IMAGE_SIZES = ['s', 'm', 'l', 'full'] as const;
const IMAGE_CLASSES = [
  ...IMAGE_ALIGNS.map((a) => `img-align-${a}`),
  ...IMAGE_SIZES.map((s) => `img-size-${s}`),
  'img-wrap',
];
const FONT_SIZE = new RegExp(
  `^(${CONTENT_FONT_SIZES.filter((s) => s !== DEFAULT_FONT_SIZE).join('|')})px$`,
);
const INLINE_TAGS = ['span', 'strong', 'em', 'b', 'i', 'u', 's'];

const CONTENT_OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: ['p', 'br', 'hr', 'ul', 'ol', 'li', 'a', 'img', ...INLINE_TAGS],
  allowedAttributes: {
    a: ['href', 'target', 'rel', 'class', 'data-file-id'],
    img: ['src', 'alt', 'class', 'width', 'height', 'data-file-id'],
    ...Object.fromEntries(INLINE_TAGS.map((t) => [t, ['style']])),
  },
  allowedClasses: { a: ['file-link'], img: IMAGE_CLASSES },
  allowedStyles: Object.fromEntries(
    INLINE_TAGS.map((t) => [t, { 'font-size': [FONT_SIZE] }]),
  ),
  allowedSchemes: ['http', 'https', 'mailto'],
  allowedSchemesByTag: { img: ['https'] },
  allowProtocolRelative: false,
};

/** What sanitizeContent needs to know about one library file. */
export type ContentFile = {
  id: string;
  kind: 'image' | 'document';
  name: string;
  url: string;
  width: number | null;
  height: number | null;
};

/** Marks an element for removal (exclusiveFilter), text included. */
const DROP = 'data-drop';

/**
 * Sanitized location content, or null when nothing visible is left.
 * `files`: the location's library — a data-file-id not in it is dropped (an
 * image) or unlinked (a file link). `mode`: 'store' strips src/href from file
 * references (saved HTML holds ids only); 'render' fills them in from the
 * library, for the public page and for loading the editor.
 */
export function sanitizeContent(
  html: string | null | undefined,
  files: ContentFile[],
  mode: 'store' | 'render',
): string | null {
  if (!html) return null;
  const byId = new Map(files.map((f) => [f.id, f]));
  // The editor links PDFs by their public URL (a plain Lexical link).
  const byUrl = new Map(
    files.filter((f) => f.kind === 'document').map((f) => [f.url, f]),
  );
  const fileFor = (id: string | undefined, kind: ContentFile['kind']) => {
    const f = id ? byId.get(id) : undefined;
    return f?.kind === kind ? f : undefined;
  };

  const clean = sanitizeHtml(html, {
    ...CONTENT_OPTIONS,
    transformTags: {
      img: (tagName, attribs) => {
        const f = fileFor(attribs['data-file-id'], 'image');
        if (!f) return { tagName, attribs: { [DROP]: '' } };
        const out: sanitizeHtml.Attributes = {
          'data-file-id': f.id,
          alt: attribs.alt ?? '',
        };
        if (attribs.class) out.class = attribs.class;
        if (mode === 'render') {
          out.src = f.url;
          if (f.width) out.width = String(f.width);
          if (f.height) out.height = String(f.height);
          out.loading = 'lazy';
          out.decoding = 'async';
        }
        return { tagName, attribs: out };
      },
      a: (tagName, attribs) => {
        const id = attribs['data-file-id'];
        const linked = attribs.href ? byUrl.get(attribs.href) : undefined;
        if (id !== undefined || linked) {
          const f = id !== undefined ? fileFor(id, 'document') : linked;
          // Its file is gone: keep the words, lose the link.
          if (!f) return { tagName: 'span', attribs: {} };
          const base = { 'data-file-id': f.id, class: 'file-link' };
          if (mode === 'store') return { tagName, attribs: base };
          return {
            tagName,
            attribs: {
              ...base,
              href: f.url,
              target: '_blank',
              rel: 'noopener noreferrer',
            },
          };
        }
        const rest = { ...attribs };
        delete rest.class;
        if (rest.href) {
          rest.href = rest.href.replace(
            /^(?:https?:\/\/)+(?=https?:\/\/)/i,
            '',
          );
        }
        return {
          tagName,
          attribs: { ...rest, target: '_blank', rel: 'noopener noreferrer' },
        };
      },
    },
    // loading/decoding are ours (render only), added after the allowlist.
    allowedAttributes: {
      ...CONTENT_OPTIONS.allowedAttributes,
      img: [
        ...(CONTENT_OPTIONS.allowedAttributes as Record<string, string[]>).img!,
        'loading',
        'decoding',
        // Read by exclusiveFilter, never output: the element is removed.
        DROP,
      ],
    },
    exclusiveFilter: (frame) => DROP in frame.attribs,
  }).trim();

  // An image alone counts as content; an emptied editor (`<p><br></p>`) doesn't.
  return /<(img|hr)\b/.test(clean) || contentPlainText(clean) ? clean : null;
}

/** Ids of the library files that stored content references. */
export function contentFileIds(html: string | null | undefined): string[] {
  if (!html) return [];
  return [
    ...new Set([...html.matchAll(/data-file-id="([^"]+)"/g)].map((m) => m[1]!)),
  ];
}

/**
 * Plain text of stored or rendered content, for search, meta descriptions and
 * JSON-LD: tags dropped, blocks separated, entities decoded, whitespace
 * collapsed.
 */
export function contentPlainText(html: string | null | undefined): string {
  if (!html) return '';
  const spaced = html.replace(/<(?:br|hr)\b[^>]*>|<\/(?:p|li)>/gi, ' ');
  return decode(
    sanitizeHtml(spaced, { allowedTags: [], allowedAttributes: {} }).replace(
      /&nbsp;/g,
      ' ',
    ),
  )
    .replace(/\s+/g, ' ')
    .trim();
}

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
