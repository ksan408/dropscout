export interface ParsedFeedItem {
  title: string;
  link: string;
  summary: string;
  rawHtml?: string;
  origLink?: string;
  publishedAt?: string;
  communityScore?: number | null;
}

export interface HttpFailureDetails {
  message: string;
  statusCode: number;
  cfMitigated: string | null;
  bodySnippet: string;
}

function stripTagsToPlainSnippet(raw: string, maxChars = 200): string {
  const cleaned = (raw ?? '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length <= maxChars) return cleaned;
  return `${cleaned.slice(0, maxChars - 1).trimEnd()}…`;
}

export function formatHttpFailure(res: Response, bodyText: string): HttpFailureDetails {
  const cfMitigated = res.headers.get('cf-mitigated');
  const bodySnippet = stripTagsToPlainSnippet(bodyText, 200);
  const parts = [`HTTP ${res.status}${res.statusText ? ` ${res.statusText}` : ''}`];
  if (cfMitigated) parts.push(`[cf-mitigated: ${cfMitigated}]`);
  if (bodySnippet) parts.push(`— ${bodySnippet}`);
  return {
    message: parts.join(' ').slice(0, 280),
    statusCode: res.status,
    cfMitigated,
    bodySnippet,
  };
}

export function extractCommunityScore(rawContent: string): number | null {
  if (!rawContent) return null;
  const match = /\bThumb\s+Score:\s*([+-]?\d+)\b/i.exec(rawContent);
  if (!match) return null;
  const num = Number.parseInt(match[1], 10);
  return Number.isFinite(num) ? num : null;
}

function unwrapCdata(raw: string): string {
  const match = /^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/i.exec(raw);
  return match ? match[1] : raw;
}

function extractTagContent(block: string, tagName: string): string {
  const escaped = tagName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`, 'i');
  const match = re.exec(block);
  if (!match) return '';
  return unwrapCdata(match[1]).trim();
}

function extractAtomLink(block: string): string {
  const linkTags = block.match(/<(?:atom:)?link\b[^>]*\/?>/gi) ?? [];
  let fallback = '';
  for (const tag of linkTags) {
    const hrefMatch = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag);
    const href = (hrefMatch?.[1] ?? hrefMatch?.[2] ?? '').trim();
    if (!href) continue;
    const relMatch = /\brel\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag);
    const rel = (relMatch?.[1] ?? relMatch?.[2] ?? 'alternate').toLowerCase();
    if (rel === 'alternate') return href;
    if (!fallback) fallback = href;
  }
  return fallback;
}

function extractRssLink(block: string): string {
  const direct = extractTagContent(block, 'link');
  if (direct && /^https?:\/\//i.test(direct.replace(/&amp;/gi, '&'))) return direct;
  const guid = extractTagContent(block, 'guid');
  if (guid && /^https?:\/\//i.test(guid.replace(/&amp;/gi, '&'))) return guid;
  const atomHref = extractAtomLink(block);
  return atomHref || direct || guid;
}

function decodeBasicXmlEntities(text: string): string {
  return text
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex: string) => {
      const cp = parseInt(hex, 16);
      return Number.isInteger(cp) && cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    })
    .replace(/&#(\d+);/g, (_m, dec: string) => {
      const cp = parseInt(dec, 10);
      return Number.isInteger(cp) && cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '';
    });
}

function isFeedXmlLike(xml: string): boolean {
  const head = xml.slice(0, 4096);
  return (
    /^(?:<\?xml\b|<rss\b|<feed\b|<rdf:RDF\b)/i.test(xml) ||
    /<(?:rss|feed|rdf:RDF|channel|item|entry)\b/i.test(head)
  );
}

function isHtmlChallengePage(raw: string): boolean {
  const head = raw.slice(0, 2048);
  return (
    /(?:<!doctype\s+html|<html\b)/i.test(head) &&
    /just a moment|cf-challenge|cloudflare|attention required|enable javascript/i.test(head)
  );
}

export function validateXmlFeedBody(rawBody: string): string {
  const trimmed = (rawBody ?? '').replace(/^\uFEFF/, '').trimStart();
  if (!trimmed) {
    throw new Error('Response body was empty');
  }
  if (/^(?:<!doctype\s+html|<html\b)/i.test(trimmed)) {
    if (isHtmlChallengePage(trimmed)) {
      throw new Error('Blocked by site anti-bot / Cloudflare HTML challenge');
    }
    throw new Error('Response is an HTML webpage, not an RSS or Atom XML feed');
  }
  if (!isFeedXmlLike(trimmed)) {
    throw new Error('Response is not valid RSS or Atom XML');
  }
  return trimmed;
}

export function deriveFallbackTitleFromText(rawText: string, maxChars = 180): string {
  const decoded = decodeBasicXmlEntities(rawText ?? '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/?(?:p|div|li)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  const firstLine =
    decoded
      .split(/\r?\n/)
      .map((line) => line.replace(/(?:^|\s)#ad(?=\s|$|[.,!?;:])/gi, ' ').replace(/\s+/g, ' ').trim())
      .find(Boolean) ?? '';
  if (firstLine.length <= maxChars) return firstLine;
  return `${firstLine.slice(0, maxChars - 1).trimEnd()}…`;
}

export function parseFeedXml(xml: string, maxItems = 25): ParsedFeedItem[] {
  const trimmed = validateXmlFeedBody(xml);

  const items: ParsedFeedItem[] = [];
  const cap = Math.max(1, maxItems);

  const rssRe = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
  let match: RegExpExecArray | null;
  while ((match = rssRe.exec(trimmed)) !== null && items.length < cap) {
    const block = match[1];
    const description = extractTagContent(block, 'description');
    const contentEncoded = extractTagContent(block, 'content:encoded');
    const rawTitle = extractTagContent(block, 'title');
    const title = rawTitle || deriveFallbackTitleFromText(description || contentEncoded);
    const link = decodeBasicXmlEntities(extractRssLink(block));
    if (!title || !link) continue;
    const origLink = decodeBasicXmlEntities(extractTagContent(block, 'feedburner:origLink')) || undefined;
    const summary = description || contentEncoded;
    const rawHtml = [contentEncoded, description].filter(Boolean).join('\n');
    const communityScore =
      extractCommunityScore(contentEncoded) ?? extractCommunityScore(description);
    const publishedAt =
      extractTagContent(block, 'pubDate') ||
      extractTagContent(block, 'dc:date') ||
      extractTagContent(block, 'published') ||
      undefined;
    items.push({ title, link, summary, rawHtml, origLink, publishedAt, communityScore });
  }

  if (items.length > 0) return items;

  const atomRe = /<entry\b[^>]*>([\s\S]*?)<\/entry>/gi;
  while ((match = atomRe.exec(trimmed)) !== null && items.length < cap) {
    const block = match[1];
    const atomSummary = extractTagContent(block, 'summary');
    const atomContent = extractTagContent(block, 'content');
    const rawTitle = extractTagContent(block, 'title');
    const title = rawTitle || deriveFallbackTitleFromText(atomSummary || atomContent);
    const link = decodeBasicXmlEntities(extractAtomLink(block) || extractTagContent(block, 'id'));
    if (!title || !link) continue;
    const origLink = decodeBasicXmlEntities(extractTagContent(block, 'feedburner:origLink')) || undefined;
    const summary = atomSummary || atomContent;
    const rawHtml = [atomContent, atomSummary].filter(Boolean).join('\n');
    const communityScore = extractCommunityScore(atomContent) ?? extractCommunityScore(atomSummary);
    const publishedAt =
      extractTagContent(block, 'published') || extractTagContent(block, 'updated') || undefined;
    items.push({ title, link, summary, rawHtml, origLink, publishedAt, communityScore });
  }

  return items;
}
