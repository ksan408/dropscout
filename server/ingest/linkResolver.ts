import type { DealWithSources } from '../../shared/types.js';
import type { DealRepository } from '../db/repositoryTypes.js';
import {
  cleanMerchantUrl,
  isAggregatorHost,
  isCheapSharkRedirectUrl,
  isKnownRedirectorUrl,
  unwrapRedirectUrl,
} from './directLinkExtractor.js';
import { isPrivateOrLoopbackHost, isSafeOutboundUrl } from './urlNormalizer.js';

const DEFAULT_MAX_HOPS = 5;
const DEFAULT_TIMEOUT_MS = 3_000;
const FAILED_RETRY_COOLDOWN_MS = 24 * 3_600_000;
const MAX_META_HTML_BYTES = 16_384;
const RESOLVER_USER_AGENT = 'DropScout/1.0 (+https://github.com/ksan408/dropscout)';

export function validateResolvableUrl(raw: string): { ok: true; url: string } | { ok: false; reason: string } {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) return { ok: false, reason: 'Empty URL' };
  if (!isSafeOutboundUrl(trimmed)) {
    return { ok: false, reason: 'Only http: and https: URLs are allowed' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, reason: 'Malformed URL' };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, reason: 'Embedded credentials are blocked' };
  }
  if (isPrivateOrLoopbackHost(trimmed)) {
    return { ok: false, reason: 'Private, loopback, link-local, or CGNAT host blocked' };
  }
  return { ok: true, url: parsed.href };
}

function isRedirectStatus(status: number): boolean {
  return status === 301 || status === 302 || status === 303 || status === 307 || status === 308;
}

function isChallengeBody(html: string): boolean {
  return /just a moment|cf-challenge|cf-browser-verification|attention required|enable javascript/i.test(
    html.slice(0, 4096),
  );
}

function extractMetaRefreshUrl(html: string, baseUrl: string): string | null {
  const match = /<meta\b[^>]*http-equiv\s*=\s*["']?refresh["']?[^>]*content\s*=\s*["'][^"']*;\s*url\s*=\s*([^"'>\s]+)["'][^>]*>/i.exec(
    html,
  );
  const altMatch =
    match ??
    /<meta\b[^>]*content\s*=\s*["'][^"']*;\s*url\s*=\s*([^"'>\s]+)["'][^>]*http-equiv\s*=\s*["']?refresh["']?[^>]*>/i.exec(
      html,
    );
  const rawTarget = (altMatch?.[1] ?? '').trim().replace(/^['"]|['"]$/g, '');
  if (!rawTarget) return null;
  try {
    return new URL(rawTarget, baseUrl).href;
  } catch {
    return null;
  }
}

async function readSmallText(res: Response, maxBytes = MAX_META_HTML_BYTES): Promise<string> {
  if (!res.body || typeof res.body.getReader !== 'function') {
    const text = await res.text();
    return text.slice(0, maxBytes);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let total = 0;
  let out = '';
  try {
    while (total < maxBytes) {
      const { value, done } = await reader.read();
      if (done || !value) break;
      total += value.byteLength;
      out += decoder.decode(value, { stream: true });
    }
    out += decoder.decode();
    await reader.cancel().catch(() => undefined);
  } catch {
    await reader.cancel().catch(() => undefined);
  }
  return out.slice(0, maxBytes);
}

async function fetchHop(
  url: string,
  method: 'HEAD' | 'GET',
  timeoutMs: number,
  fetchFn: typeof fetch,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchFn(url, {
      method,
      redirect: 'manual',
      headers: {
        'User-Agent': RESOLVER_USER_AGENT,
        Accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
      },
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

export interface RedirectChainResult {
  ok: boolean;
  finalUrl: string | null;
  hops: number;
  error?: string;
}

export async function resolveRedirectChain(
  startUrl: string,
  opts: {
    fetchFn?: typeof fetch;
    maxHops?: number;
    timeoutMs?: number;
  } = {},
): Promise<RedirectChainResult> {
  const fetchFn = opts.fetchFn ?? fetch;
  const maxHops = Math.max(1, Math.min(5, opts.maxHops ?? DEFAULT_MAX_HOPS));
  const timeoutMs = Math.max(500, Math.min(5000, opts.timeoutMs ?? DEFAULT_TIMEOUT_MS));

  let current = unwrapRedirectUrl(startUrl, 3);
  let hops = 0;

  // Never chase CheapShark redirect endpoints server-side
  if (isCheapSharkRedirectUrl(current)) {
    const check = validateResolvableUrl(current);
    return check.ok
      ? { ok: true, finalUrl: check.url, hops: 0 }
      : { ok: false, finalUrl: null, hops: 0, error: check.reason };
  }

  for (let i = 0; i < maxHops; i++) {
    current = unwrapRedirectUrl(current, 3);
    if (isCheapSharkRedirectUrl(current)) {
      const csCheck = validateResolvableUrl(current);
      return csCheck.ok
        ? { ok: true, finalUrl: csCheck.url, hops }
        : { ok: false, finalUrl: null, hops, error: csCheck.reason };
    }

    const valid = validateResolvableUrl(current);
    if (!valid.ok) {
      return { ok: false, finalUrl: null, hops, error: valid.reason };
    }
    current = valid.url;

    // Stop early if we already unwrapped to a clean non-redirector merchant host
    let currentHost = '';
    try {
      currentHost = new URL(current).hostname.toLowerCase().replace(/^www\./, '');
    } catch {
      return { ok: false, finalUrl: null, hops, error: 'Malformed URL' };
    }
    if (!isKnownRedirectorUrl(current) && !isAggregatorHost(currentHost)) {
      const cleaned = cleanMerchantUrl(current);
      return cleaned
        ? { ok: true, finalUrl: cleaned, hops }
        : { ok: false, finalUrl: null, hops, error: 'Blocked final URL' };
    }

    let res: Response;
    try {
      res = await fetchHop(current, 'HEAD', timeoutMs, fetchFn);
      if (res.status === 405 || res.status === 501) {
        res = await fetchHop(current, 'GET', timeoutMs, fetchFn);
      }
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.name === 'AbortError'
            ? 'Redirect lookup timed out'
            : err.message
          : 'Redirect lookup failed';
      return { ok: false, finalUrl: null, hops, error: msg };
    }

    if (res.headers.get('cf-mitigated')) {
      return { ok: false, finalUrl: null, hops, error: 'Blocked by anti-bot challenge' };
    }
    if (res.status === 403 || res.status === 429 || res.status === 503) {
      return { ok: false, finalUrl: null, hops, error: `HTTP ${res.status}` };
    }

    if (isRedirectStatus(res.status)) {
      const location = res.headers.get('location');
      if (!location) {
        return { ok: false, finalUrl: null, hops, error: 'Redirect missing Location header' };
      }
      let nextUrl: string;
      try {
        nextUrl = new URL(location, current).href;
      } catch {
        return { ok: false, finalUrl: null, hops, error: 'Invalid redirect Location URL' };
      }
      const nextCheck = validateResolvableUrl(nextUrl);
      if (!nextCheck.ok) {
        return { ok: false, finalUrl: null, hops, error: nextCheck.reason };
      }
      current = nextCheck.url;
      hops += 1;
      continue;
    }

    if (res.ok) {
      const contentType = (res.headers.get('content-type') ?? '').toLowerCase();
      if (contentType.includes('text/html') && isKnownRedirectorUrl(current)) {
        // Retry with GET if HEAD returned empty 200 on a redirect interstitial
        let body = await readSmallText(res);
        if (!body.trim()) {
          try {
            const getRes = await fetchHop(current, 'GET', timeoutMs, fetchFn);
            if (getRes.headers.get('cf-mitigated') || getRes.status === 403 || getRes.status === 429 || getRes.status === 503) {
              return { ok: false, finalUrl: null, hops, error: `HTTP ${getRes.status}` };
            }
            if (isRedirectStatus(getRes.status)) {
              const loc = getRes.headers.get('location');
              if (loc) {
                const resolved = new URL(loc, current).href;
                const check = validateResolvableUrl(resolved);
                if (!check.ok) return { ok: false, finalUrl: null, hops, error: check.reason };
                current = check.url;
                hops += 1;
                continue;
              }
            }
            body = await readSmallText(getRes);
          } catch {
            return { ok: false, finalUrl: null, hops, error: 'Interstitial GET failed' };
          }
        }
        if (isChallengeBody(body)) {
          return { ok: false, finalUrl: null, hops, error: 'Anti-bot HTML challenge' };
        }
        const metaTarget = extractMetaRefreshUrl(body, current);
        if (metaTarget) {
          const check = validateResolvableUrl(metaTarget);
          if (!check.ok) return { ok: false, finalUrl: null, hops, error: check.reason };
          current = check.url;
          hops += 1;
          continue;
        }
      }

      if (!isKnownRedirectorUrl(current) && !isAggregatorHost(currentHost)) {
        const cleaned = cleanMerchantUrl(current);
        return cleaned
          ? { ok: true, finalUrl: cleaned, hops }
          : { ok: false, finalUrl: null, hops, error: 'Blocked final URL' };
      }
      return { ok: false, finalUrl: null, hops, error: 'Did not resolve past redirector' };
    }

    return { ok: false, finalUrl: null, hops, error: `HTTP ${res.status}` };
  }

  // After max hops, check if final URL already landed on a valid merchant host
  const unwrapped = unwrapRedirectUrl(current, 3);
  const finalValid = validateResolvableUrl(unwrapped);
  if (finalValid.ok) {
    const finalHost = new URL(finalValid.url).hostname.toLowerCase().replace(/^www\./, '');
    if (!isKnownRedirectorUrl(finalValid.url) && !isAggregatorHost(finalHost)) {
      const cleaned = cleanMerchantUrl(finalValid.url);
      if (cleaned) return { ok: true, finalUrl: cleaned, hops };
    }
  }
  return { ok: false, finalUrl: null, hops, error: `Exceeded max ${maxHops} redirect hops` };
}

export interface ResolveDealLinkResponse {
  deal: DealWithSources;
  resolved: boolean;
  cached: boolean;
  fallbackUrl: string;
  error?: string;
}

export async function resolveDealLink(
  repo: DealRepository,
  dealId: string,
  opts: { fetchFn?: typeof fetch; nowMs?: number } = {},
): Promise<ResolveDealLinkResponse | null> {
  const deal = await repo.getDealById(dealId);
  if (!deal) return null;

  const nowMs = opts.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const fallbackUrl = deal.sourceUrl ?? deal.canonicalUrl;

  if (deal.linkStatus === 'DIRECT' && deal.directUrl) {
    return { deal, resolved: true, cached: true, fallbackUrl };
  }
  if (deal.linkStatus === 'SOURCE_ONLY') {
    return { deal, resolved: false, cached: true, fallbackUrl };
  }
  if (deal.linkStatus === 'RESOLVE_FAILED' && deal.linkResolvedAt) {
    const lastAttemptMs = Date.parse(deal.linkResolvedAt);
    if (Number.isFinite(lastAttemptMs) && nowMs - lastAttemptMs < FAILED_RETRY_COOLDOWN_MS) {
      return { deal, resolved: false, cached: true, fallbackUrl };
    }
  }

  const candidateUrl = deal.directUrl;
  if (!candidateUrl) {
    const updated = await repo.updateDealLink(deal.id, {
      directUrl: null,
      linkStatus: 'SOURCE_ONLY',
      linkResolvedAt: nowIso,
    });
    return { deal: updated ?? deal, resolved: false, cached: false, fallbackUrl };
  }

  // CheapShark redirects are passed straight through without server fetch
  if (isCheapSharkRedirectUrl(candidateUrl)) {
    const updated = await repo.updateDealLink(deal.id, {
      directUrl: candidateUrl,
      linkStatus: 'DIRECT',
      linkResolvedAt: nowIso,
    });
    return { deal: updated ?? deal, resolved: true, cached: false, fallbackUrl };
  }

  const result = await resolveRedirectChain(candidateUrl, { fetchFn: opts.fetchFn });
  if (result.ok && result.finalUrl) {
    const updated = await repo.updateDealLink(deal.id, {
      directUrl: result.finalUrl,
      linkStatus: 'DIRECT',
      linkResolvedAt: nowIso,
    });
    return { deal: updated ?? deal, resolved: true, cached: false, fallbackUrl };
  }

  const updated = await repo.updateDealLink(deal.id, {
    directUrl: null,
    linkStatus: 'RESOLVE_FAILED',
    linkResolvedAt: nowIso,
  });
  return {
    deal: updated ?? deal,
    resolved: false,
    cached: false,
    fallbackUrl,
    error: result.error,
  };
}
