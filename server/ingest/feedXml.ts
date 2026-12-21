export interface ParsedFeedItem {
  title: string;
  link: string;
  summary: string;
  publishedAt?: string;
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
    .replace(/&#39;|&apos;/gi, "'");
}

function isFeedXmlLike(xml: string): boolean {
  return /<(?:rss|feed|rdf:RDF|channel|item|entry)\b/i.test(xml.slice(0, 4096));
}

function isHtmlChallengePage(raw: string): boolean {
  const head = raw.slice(0, 2048);
  return (
    /(?:<!doctype\s+html|<html\b)/i.test(head) &&
    /just a moment|cf-challenge|cloudflare|attention required|enable javascript/i.test(head)
  );
}

export function parseFeedXml(xml: string, maxItems = 25): ParsedFeedItem[] {
  const trimmed = xml.trim();
  if (!trimmed) {
    throw new Error('Response body was empty');
  }
  if (isHtmlChallengePage(trimmed)) {
    throw new Error('Blocked by site anti-bot / Cloudflare HTML challenge');
  }
  if (!isFeedXmlLike(trimmed)) {
    throw new Error('Response is not valid RSS or Atom XML');
  }

  const items: ParsedFeedItem[] = [];
  const cap = Math.max(1, maxItems);

  const rssRe = /<item\b[^>]*>([\s\S]*?)<\/item>/gi;
  let match: RegExpExecArray | null;
  while ((match = rssRe.exec(trimmed)) !== null && items.length < cap) {
    const block = match[1];
    const title = extractTagContent(block, 'title');
    const link = decodeBasicXmlEntities(extractRssLink(block));
    if (!title || !link) continue;
    const summary =
      extractTagContent(block, 'description') || extractTagContent(block, 'content:encoded');
    const publishedAt =
      extractTagContent(block, 'pubDate') ||
      extractTagContent(block, 'dc:date') ||
      extractTagContent(block, 'published') ||
      undefined;
    items.push({ title, link, summary, publishedAt });
  }

  if (items.length > 0) return items;

  const atomRe = /<entry\b[^>]*>([\s\S]*?)<\/entry>/gi;
  while ((match = atomRe.exec(trimmed)) !== null && items.length < cap) {
    const block = match[1];
    const title = extractTagContent(block, 'title');
    const link = decodeBasicXmlEntities(extractAtomLink(block) || extractTagContent(block, 'id'));
    if (!title || !link) continue;
    const summary = extractTagContent(block, 'summary') || extractTagContent(block, 'content');
    const publishedAt =
      extractTagContent(block, 'published') || extractTagContent(block, 'updated') || undefined;
    items.push({ title, link, summary, publishedAt });
  }

  return items;
}
