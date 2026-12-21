import { isSafeOutboundUrl } from './urlNormalizer.js';

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  mdash: '—',
  ndash: '–',
  hellip: '…',
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
  trade: '™',
  reg: '®',
  copy: '©',
  cent: '¢',
  pound: '£',
  euro: '€',
};

const ENTITY_REGEX = /&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g;

function decodeNumericEntity(body: string): string | null {
  const isHex = body.startsWith('#x') || body.startsWith('#X');
  const numStr = isHex ? body.slice(2) : body.slice(1);
  const codePoint = parseInt(numStr, isHex ? 16 : 10);
  if (!Number.isInteger(codePoint) || codePoint < 0 || codePoint > 0x10ffff) {
    return null;
  }
  // Skip UTF-16 surrogates and null/control chars except whitespace
  if (codePoint >= 0xd800 && codePoint <= 0xdfff) return null;
  if (codePoint < 0x20 && codePoint !== 0x09 && codePoint !== 0x0a && codePoint !== 0x0d) {
    return ' ';
  }
  try {
    return String.fromCodePoint(codePoint);
  } catch {
    return null;
  }
}

export function decodeHtmlEntities(input: string): string {
  return input.replace(ENTITY_REGEX, (match, body: string) => {
    if (body.startsWith('#')) {
      return decodeNumericEntity(body) ?? '';
    }
    const lower = body.toLowerCase();
    return Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, lower)
      ? NAMED_ENTITIES[lower]
      : match;
  });
}

function stripTagsAndDangerousBlocks(text: string): string {
  return text
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi, ' ')
    .replace(/<object\b[^>]*>[\s\S]*?<\/object>/gi, ' ')
    .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/?(?:p|div|li|tr|h[1-6]|blockquote)\b[^>]*>/gi, ' ')
    .replace(/<img\b[^>]*>/gi, ' ')
    .replace(/<\/?[a-zA-Z!][^>]*>/g, '');
}

export function sanitizeHtmlToText(raw: string | null | undefined, maxLength = 800): string {
  if (!raw) return '';

  const stripped = stripTagsAndDangerousBlocks(String(raw));
  const decoded = decodeHtmlEntities(stripped);
  // Second strip only handles RSS feeds that entity-encode HTML tags (e.g. &lt;p&gt;...&lt;img&gt;).
  // Double-encoded literals like &amp;lt;script&amp;gt; decode once to &lt;script&gt; (no '<'), staying safe text.
  const cleaned = /<[a-zA-Z!/]/.test(decoded) ? stripTagsAndDangerousBlocks(decoded) : decoded;

  const collapsed = cleaned.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').replace(/\s+/g, ' ').trim();
  if (collapsed.length <= maxLength) return collapsed;
  return `${collapsed.slice(0, Math.max(0, maxLength - 1)).trimEnd()}…`;
}

export function sanitizeTitle(raw: string | null | undefined): string {
  return sanitizeHtmlToText(raw, 280);
}

export function sanitizeUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const cleaned = String(raw).trim().replace(/&amp;/gi, '&');
  return isSafeOutboundUrl(cleaned) ? cleaned : null;
}
