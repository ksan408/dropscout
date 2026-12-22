import type { LinkStatus } from '../../shared/types.js';
import { isPrivateOrLoopbackHost, isSafeOutboundUrl } from './urlNormalizer.js';

const AGGREGATOR_HOSTS = [
  'slickdeals.net',
  'dealnews.com',
  '9to5toys.com',
  'gun.deals',
  'hip2save.com',
  'moneysavingmom.com',
  'doctorofcredit.com',
  'techbargains.com',
  'gg.deals',
  'gamerpower.com',
  'bsky.app',
  'toolguyd.com',
  'tomshardware.com',
] as const;

const SOCIAL_HOSTS = [
  'facebook.com',
  'fb.com',
  'twitter.com',
  'x.com',
  'instagram.com',
  'pinterest.com',
  'youtube.com',
  'youtu.be',
  'tiktok.com',
  't.me',
  'discord.com',
  'discord.gg',
  'reddit.com',
  'redd.it',
  'threads.net',
  'linkedin.com',
] as const;

const REDIRECTOR_HOST_SUFFIXES = [
  'amzn.to',
  'a.co',
  'howl.me',
  'howl.link',
  'rstyle.me',
  'go.skimresources.com',
  'click.linksynergy.com',
  'anrdoezrs.net',
  'dpbolvw.net',
  'tkqlhce.com',
  'jdoqocy.com',
  'kqzyfj.com',
  'sjv.io',
  'pxf.io',
  '7tiv.net',
  'evyy.net',
  'link.amazon',
  'shop-links.co',
  'bit.ly',
  'tinyurl.com',
  'tidd.ly',
  'buff.ly',
  'ow.ly',
  'bby.me',
  'geni.us',
  'awin1.com',
  'shareasale.com',
  'avantlink.com',
  'redirectingat.com',
  'linksynergy.com',
  'pjatr.com',
  'pntra.com',
  'gopjn.com',
] as const;

const REDIRECT_QUERY_KEYS = [
  'u2',
  'url',
  'dest',
  'destination',
  'target',
  'redirect',
  'redirect_url',
  'murl',
  'to',
  'r',
  'u',
  'link',
  'offer',
] as const;

const MERCHANT_TRACKING_EXACT = new Set([
  'fbclid',
  'gclid',
  'yclid',
  'dclid',
  'msclkid',
  'ref',
  'tag',
  'affid',
  'affiliate',
  'ascsubtag',
  'irclickid',
  'irgwc',
  'clickid',
  'campid',
  'ranmid',
  'raneaid',
  'ransiteid',
  'cjevent',
  'source',
  'linkcode',
  'linkid',
  'iref',
  'spm',
  'igshid',
  'si',
  'gad_source',
  'gbraid',
  'wbraid',
]);

const MERCHANT_TRACKING_PREFIXES = [
  'utm_',
  'ref_',
  'aff_',
  'subid',
  'sc_',
  'mc_',
  'pf_rd_',
  'pd_rd_',
] as const;

const PRODUCT_ID_PARAMS = new Set([
  'id',
  'pid',
  'sku',
  'item',
  'itemid',
  'asin',
  'product',
  'dealid',
  'p',
  'v',
  'upc',
  'variant',
  'offerid',
]);

const MEDIA_EXT_RE = /\.(?:jpe?g|png|webp|gif|svg|avif|ico|mp4|webm|mov|mp3|css|js)(?:$|[?#])/i;
const NOISE_PATH_RE =
  /(?:\/comments?\/?|#comments|#respond|\/login|\/signin|\/sign-in|\/account|\/register|\/unsubscribe|\/privacy|\/terms|\/tos\b|\/legal|\/author\/|\/tag\/|\/category\/|\/categories\/|\/wp-content\/|\/cdn-cgi\/|\/search\b|\/feed\/?$)/i;
const OUTBOUND_PATH_RE =
  /(?:\/gotodeal\/|\/lw\/artclick|\/out\/|\/go\/|\/click\b|\/redirect\b|\/redir\b)/i;
const CTA_ANCHOR_RE =
  /\b(buy|shop|get\s+deal|view\s+deal|claim|grab|check\s+price|see\s+deal|go\s+to\s+deal|order\s+now|open\s+offer)\b/i;
const RETAILER_ANCHOR_RE =
  /\b(amazon|walmart|target|best\s*buy|newegg|b&h|steam|gog|epic(?:\s+games)?|lowe'?s|home\s+depot|costco|nintendo|playstation|xbox|apple|dell|lenovo|hp|adidas|nike|ebay|brownells|palmetto|midway)\b/i;
const PRODUCT_PATH_RE = /\/(?:dp|gp\/product|ip|p|pd|app|product|products|item|bundle)\//i;
const BLOG_DATE_SLUG_RE = /\/20\d{2}\/\d{2}(?:\/\d{2})?\//;

function decodeHtmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/gi, '&')
    .replace(/&#0*38;/g, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>');
}

function getHostname(rawUrl: string): string | null {
  try {
    return new URL(rawUrl).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return null;
  }
}

function hostMatches(host: string, target: string): boolean {
  return host === target || host.endsWith(`.${target}`);
}

export function isCheapSharkRedirectUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    return host === 'cheapshark.com' && /^\/redirect(?:\/|$)/i.test(parsed.pathname);
  } catch {
    return false;
  }
}

export function isAggregatorHost(hostname: string): boolean {
  const clean = hostname.toLowerCase().replace(/^www\./, '');
  return AGGREGATOR_HOSTS.some((h) => hostMatches(clean, h));
}

function isSocialHost(hostname: string): boolean {
  const clean = hostname.toLowerCase().replace(/^www\./, '');
  return SOCIAL_HOSTS.some((h) => hostMatches(clean, h));
}

function isTrackingParam(key: string): boolean {
  const lower = key.toLowerCase();
  if (PRODUCT_ID_PARAMS.has(lower)) return false;
  if (MERCHANT_TRACKING_EXACT.has(lower)) return true;
  return MERCHANT_TRACKING_PREFIXES.some((prefix) => lower.startsWith(prefix));
}

export function cleanMerchantUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!isSafeOutboundUrl(trimmed)) return null;
  if (isPrivateOrLoopbackHost(trimmed)) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.username || parsed.password) return null;
  const host = parsed.hostname.toLowerCase();
  if (/(^|\.)amazon\./i.test(host)) {
    parsed.pathname = parsed.pathname.replace(/\/ref=[^/]*\/?$/i, '');
  }

  const nextParams = new URLSearchParams();
  parsed.searchParams.forEach((value, key) => {
    if (!isTrackingParam(key)) {
      nextParams.append(key, value);
    }
  });
  parsed.search = nextParams.toString();
  parsed.hash = '';
  return parsed.href;
}

function tryDecodeUrlCandidate(value: string): string | null {
  let candidate = value.trim();
  if (!candidate) return null;

  for (let i = 0; i < 2; i++) {
    if (/^https?:\/\//i.test(candidate)) break;
    try {
      const decoded = decodeURIComponent(candidate);
      if (decoded === candidate) break;
      candidate = decoded.trim();
    } catch {
      break;
    }
  }

  if (!/^https?:\/\//i.test(candidate)) return null;
  if (!isSafeOutboundUrl(candidate) || isPrivateOrLoopbackHost(candidate)) return null;
  return candidate;
}

export function unwrapRedirectUrl(rawUrl: string, maxDepth = 3): string {
  let current = rawUrl.trim();
  if (!isSafeOutboundUrl(current)) return current;

  for (let depth = 0; depth < maxDepth; depth++) {
    let parsed: URL;
    try {
      parsed = new URL(current);
    } catch {
      break;
    }

    let next: string | null = null;
    for (const key of REDIRECT_QUERY_KEYS) {
      const val = parsed.searchParams.get(key);
      if (!val) continue;
      const decoded = tryDecodeUrlCandidate(val);
      if (decoded && decoded !== current) {
        next = decoded;
        break;
      }
    }
    if (!next) {
      // Fallback: check any query parameter value matching an encoded http/https URL
      for (const [, val] of parsed.searchParams.entries()) {
        const decoded = tryDecodeUrlCandidate(val);
        if (decoded && decoded !== current) {
          next = decoded;
          break;
        }
      }
    }

    if (!next) break;
    current = next;
  }

  return current;
}

export function isKnownRedirectorUrl(rawUrl: string): boolean {
  if (isCheapSharkRedirectUrl(rawUrl)) return false;

  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return false;
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  if (host.startsWith('goto.') || /^imp\.i\d+\./i.test(host)) return true;
  if (REDIRECTOR_HOST_SUFFIXES.some((suffix) => hostMatches(host, suffix))) return true;

  if (OUTBOUND_PATH_RE.test(parsed.pathname)) return true;
  if (hostMatches(host, 'gamerpower.com') && /^\/open\//i.test(parsed.pathname)) return true;
  if (
    hostMatches(host, 'slickdeals.net') &&
    (parsed.searchParams.has('u2') || parsed.searchParams.has('u3'))
  ) {
    return true;
  }

  return false;
}

interface LinkCandidate {
  url: string;
  anchorText: string;
  status: Extract<LinkStatus, 'DIRECT' | 'REDIRECT_PENDING'>;
  score: number;
}

function isNoiseCandidate(rawUrl: string, itemHost: string | null): boolean {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return true;
  }
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  if (!host || isSocialHost(host)) return true;
  if (MEDIA_EXT_RE.test(parsed.pathname)) return true;
  if (NOISE_PATH_RE.test(`${parsed.pathname}${parsed.hash}`)) return true;

  // Reject bare Google search links used as editorial citations
  if (host === 'google.com' && /^\/search\b/i.test(parsed.pathname)) return true;

  const isOutboundRedirect = isKnownRedirectorUrl(rawUrl);
  if (itemHost && hostMatches(host, itemHost) && !isOutboundRedirect) return true;
  if (isAggregatorHost(host) && !isOutboundRedirect) return true;

  return false;
}

function scoreCandidate(
  url: string,
  anchorText: string,
  status: 'DIRECT' | 'REDIRECT_PENDING',
  merchant: string,
): number {
  let score = status === 'DIRECT' ? 40 : 20;
  const lowerAnchor = anchorText.toLowerCase();
  const lowerMerchant = merchant.trim().toLowerCase();
  const host = getHostname(url) ?? '';

  if (CTA_ANCHOR_RE.test(anchorText)) score += 30;
  if (RETAILER_ANCHOR_RE.test(anchorText)) score += 20;
  if (
    lowerMerchant &&
    lowerMerchant !== 'community deal' &&
    lowerMerchant.length >= 3 &&
    (lowerAnchor.includes(lowerMerchant) || host.includes(lowerMerchant.replace(/[^a-z0-9]/g, '')))
  ) {
    score += 25;
  }
  if (PRODUCT_PATH_RE.test(url)) score += 15;
  if (RETAILER_ANCHOR_RE.test(host)) score += 12;
  if (BLOG_DATE_SLUG_RE.test(url)) score -= 25;
  if (lowerAnchor.startsWith('http://') || lowerAnchor.startsWith('https://')) score += 8;
  return score;
}

export interface ExtractDirectLinkInput {
  rawHtml?: string;
  itemLink: string;
  origLink?: string;
  merchant?: string;
}

export interface ExtractDirectLinkResult {
  directUrl: string | null;
  linkStatus: Extract<LinkStatus, 'DIRECT' | 'REDIRECT_PENDING' | 'SOURCE_ONLY'>;
}

export function extractDirectLink(input: ExtractDirectLinkInput): ExtractDirectLinkResult {
  const itemHost = getHostname(input.itemLink);
  const merchant = input.merchant ?? '';
  const candidates: LinkCandidate[] = [];
  const seen = new Set<string>();

  const consider = (rawHref: string, anchorText: string, bonus = 0) => {
    const decoded = decodeHtmlEntities(rawHref).trim();
    if (!isSafeOutboundUrl(decoded) || isPrivateOrLoopbackHost(decoded)) return;

    const unwrapped = unwrapRedirectUrl(decoded, 3);
    if (!isSafeOutboundUrl(unwrapped) || isPrivateOrLoopbackHost(unwrapped)) return;

    if (isNoiseCandidate(unwrapped, itemHost)) return;

    const isRedirect = isKnownRedirectorUrl(unwrapped);
    const cleaned = isRedirect ? unwrapped : cleanMerchantUrl(unwrapped);
    if (!cleaned || seen.has(cleaned)) return;
    seen.add(cleaned);

    const status: 'DIRECT' | 'REDIRECT_PENDING' = isRedirect ? 'REDIRECT_PENDING' : 'DIRECT';
    const score = scoreCandidate(cleaned, anchorText, status, merchant) + bonus;
    candidates.push({ url: cleaned, anchorText, status, score });
  };

  // 1. Parse all anchor tags from raw HTML BEFORE sanitization
  const html = input.rawHtml ?? '';
  const anchorRe = /<a\b[^>]*href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))[^>]*>([\s\S]*?)<\/a>/gi;
  let match: RegExpExecArray | null;
  while ((match = anchorRe.exec(html)) !== null) {
    const href = match[1] ?? match[2] ?? match[3] ?? '';
    const innerText = (match[4] ?? '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    consider(href, innerText);
  }

  // 1b. Fallback for plain-text feeds (e.g. Bluesky/Wario64): scan bare https:// URLs and scheme-less shortlinks
  if (candidates.length === 0 && html) {
    const plainText = decodeHtmlEntities(html)
      .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex: string) => {
        const cp = parseInt(hex, 16);
        return Number.isInteger(cp) && cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : ' ';
      })
      .replace(/&#(\d+);/g, (_m, dec: string) => {
        const cp = parseInt(dec, 10);
        return Number.isInteger(cp) && cp >= 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : ' ';
      })
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, ' ');

    const bareUrlRe = /https?:\/\/[^\s<>"')]+/gi;
    let urlMatch: RegExpExecArray | null;
    while ((urlMatch = bareUrlRe.exec(plainText)) !== null) {
      const cleanedRaw = urlMatch[0].replace(/[.,!?;:\]]+$/, '');
      consider(cleanedRaw, cleanedRaw, 2);
    }

    const shortlinkRe =
      /(?<![a-z0-9/@.-])((?:buff\.ly|amzn\.to|a\.co|link\.amazon|howl\.me|howl\.link|rstyle\.me|bit\.ly|tinyurl\.com|tidd\.ly|shop-links\.co|bby\.me|geni\.us)\/[A-Za-z0-9._~:/?#[\]@!$&'()*+,;=-]+)/gi;
    let shortMatch: RegExpExecArray | null;
    while ((shortMatch = shortlinkRe.exec(plainText)) !== null) {
      const token = shortMatch[1].replace(/[.,!?;:\]]+$/, '');
      if (token.includes('/') && token.split('/')[1]?.length >= 2) {
        consider(`https://${token}`, token, 1);
      }
    }
  }

  // 2. Also check feedburner:origLink if present
  if (input.origLink) {
    consider(input.origLink, merchant, 10);
  }

  // 3. Check itemLink itself (in case feed links directly to a merchant or embeds ?u2=...)
  if (input.itemLink) {
    const unwrappedItem = unwrapRedirectUrl(input.itemLink, 3);
    const itemUnwrappedHost = getHostname(unwrappedItem);
    if (
      unwrappedItem !== input.itemLink ||
      (itemUnwrappedHost && !isAggregatorHost(itemUnwrappedHost)) ||
      isKnownRedirectorUrl(unwrappedItem)
    ) {
      consider(unwrappedItem, merchant, 5);
    }
  }

  if (candidates.length === 0) {
    return { directUrl: null, linkStatus: 'SOURCE_ONLY' };
  }

  candidates.sort((a, b) => b.score - a.score);
  return {
    directUrl: candidates[0].url,
    linkStatus: candidates[0].status,
  };
}
