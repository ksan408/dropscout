import { isValidCheapSharkDealId } from '../../shared/schemas.js';
import type { FeedConfig, FeedType, LinkStatus } from '../../shared/types.js';
import type { RawFeedItemInput } from '../engine/rulesEngine.js';
import { cleanMerchantUrl } from './directLinkExtractor.js';
import { formatHttpFailure } from './feedXml.js';
import { isAllowedFeedUrl } from './urlNormalizer.js';

export const JSON_FEED_USER_AGENT =
  'DropScout/1.0 (+https://github.com/ksan408/dropscout)';
export const EPIC_FREE_GAMES_URL =
  'https://store-site-backend-static-ipv4.ak.epicgames.com/freeGamesPromotions?locale=en-US&country=US&allowCountries=US';
const FETCH_TIMEOUT_MS = 8_000;

export function inferFeedTypeFromUrl(url: string): FeedType {
  const lower = (url ?? '').toLowerCase();
  if (lower.includes('gamerpower.com/api/')) return 'JSON_GAMERPOWER';
  if (lower.includes('cheapshark.com/api/')) return 'JSON_CHEAPSHARK';
  if (lower.includes('store.steampowered.com/api/featuredcategories')) {
    return 'JSON_STEAM_SPECIALS';
  }
  if (lower.includes('epicgames.com/freegamespromotions')) {
    return 'JSON_EPIC';
  }
  return 'RSS';
}

const CHEAPSHARK_STORES: Record<string, string> = {
  '1': 'Steam',
  '2': 'GamersGate',
  '3': 'GreenManGaming',
  '7': 'GOG',
  '8': 'Origin',
  '11': 'Humble Store',
  '13': 'Uplay',
  '15': 'Fanatical',
  '21': 'WinGameStore',
  '23': 'GameBillet',
  '24': 'Voidu',
  '25': 'Epic Games Store',
  '27': 'Gamesplanet',
  '28': 'Gamesload',
  '29': '2Game',
  '30': 'IndieGala',
  '31': 'Blizzard Shop',
  '33': 'DLGamer',
  '34': 'Noctre',
  '35': 'DreamGame',
};

function parseDollarWorth(raw: unknown): number | null {
  if (typeof raw !== 'string') return null;
  const match = /\$(\d+(?:,\d{3})*(?:\.\d{1,2})?)/.exec(raw);
  if (!match) return null;
  const val = Number(match[1].replace(/,/g, ''));
  return Number.isFinite(val) && val > 0 ? val : null;
}

function parseGamerPowerDate(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || !raw.trim() || raw.trim().toUpperCase() === 'N/A') {
    return undefined;
  }
  const normalized = raw.trim().replace(' ', 'T');
  const isoCandidate = normalized.endsWith('Z') ? normalized : `${normalized}Z`;
  const ts = Date.parse(isoCandidate);
  return Number.isFinite(ts) ? new Date(ts).toISOString() : undefined;
}

function inferGamerPowerMerchant(platforms: string, title: string): string {
  const hay = `${platforms} ${title}`.toLowerCase();
  if (hay.includes('epic')) return 'Epic Games Store';
  if (hay.includes('steam')) return 'Steam';
  if (hay.includes('gog')) return 'GOG';
  if (hay.includes('itch.io') || hay.includes('itch')) return 'itch.io';
  if (hay.includes('ubisoft')) return 'Ubisoft Store';
  if (hay.includes('playstation') || hay.includes('ps5') || hay.includes('ps4')) return 'PlayStation Store';
  if (hay.includes('xbox')) return 'Xbox Store';
  if (hay.includes('nintendo')) return 'Nintendo eShop';
  return 'GamerPower';
}

const LOW_VALUE_GIVEAWAY_RE =
  /\b(beta\s+key|closed\s+beta|alpha\s+key|loot\s*box|in[\s-]?game\s+item|skin\s+pack|starter\s+pack|dlc\s+pack|xp\s+boost|crate\s+key)\b/i;

export function parseGamerPowerPayload(
  payload: unknown,
  opts: {
    feedId: string;
    feedName: string;
    includeExtras?: boolean;
    maxItems?: number;
    nowMs?: number;
  },
): RawFeedItemInput[] {
  if (!Array.isArray(payload)) {
    throw new Error('GamerPower API returned non-array JSON');
  }
  const maxItems = Math.max(1, opts.maxItems ?? 30);
  const items: RawFeedItemInput[] = [];

  for (const row of payload) {
    if (items.length >= maxItems) break;
    if (!row || typeof row !== 'object') continue;
    const r = row as Record<string, unknown>;
    const status = String(r.status ?? '').trim().toLowerCase();
    if (status && status !== 'active') continue;

    const title = String(r.title ?? '').trim();
    const rawUrl = String(r.open_giveaway_url ?? r.open_giveaway ?? r.gamerpower_url ?? '').trim();
    if (!title || !rawUrl) continue;

    const type = String(r.type ?? '').trim();
    const isFullGame = type.toLowerCase() === 'game';
    if (!opts.includeExtras) {
      if (!isFullGame) continue;
      if (LOW_VALUE_GIVEAWAY_RE.test(title)) continue;
    }

    const platforms = String(r.platforms ?? '').trim();
    const worth = parseDollarWorth(r.worth);
    const desc = String(r.description ?? '').trim();
    const summaryParts = [platforms ? `Platforms: ${platforms}.` : '', desc].filter(Boolean);
    const valueLabel = worth ? `$0.00 (Reg $${worth.toFixed(2)})` : '$0.00 Free Game';

    const openUrl = String(r.open_giveaway_url ?? r.open_giveaway ?? '').trim();
    const listingUrl = String(r.gamerpower_url ?? '').trim();
    const sourceUrl = listingUrl || openUrl || rawUrl;
    let forcedDirectUrl: string | null = null;
    let forcedLinkStatus: LinkStatus = 'SOURCE_ONLY';
    if (openUrl) {
      let isGamerPowerHop = false;
      try {
        const host = new URL(openUrl).hostname.toLowerCase().replace(/^www\./, '');
        isGamerPowerHop = host === 'gamerpower.com' || host.endsWith('.gamerpower.com');
      } catch {
        isGamerPowerHop = false;
      }
      if (isGamerPowerHop && openUrl !== listingUrl) {
        forcedDirectUrl = openUrl;
        forcedLinkStatus = 'REDIRECT_PENDING';
      } else if (!isGamerPowerHop) {
        forcedDirectUrl = cleanMerchantUrl(openUrl) ?? openUrl;
        forcedLinkStatus = 'DIRECT';
      }
    }

    items.push({
      feedId: opts.feedId,
      feedName: opts.feedName,
      feedCategoryHint: 'FREEBIE',
      rawTitle: title,
      rawSummary: summaryParts.join(' '),
      rawUrl,
      publishedAt: parseGamerPowerDate(r.published_date),
      expiresAt: parseGamerPowerDate(r.end_date) ?? null,
      nowMs: opts.nowMs,
      forcedLane: 'FREEBIE',
      forcedSubCategory: 'DIGITAL',
      forcedMerchant: inferGamerPowerMerchant(platforms, title),
      forcedSalePrice: 0,
      forcedOrigPrice: worth,
      forcedDiscountPct: 100,
      forcedValueLabel: valueLabel,
      forcedDirectUrl,
      forcedSourceUrl: sourceUrl,
      forcedLinkStatus,
    });
  }

  return items;
}

export function parseCheapSharkPayload(
  payload: unknown,
  opts: {
    feedId: string;
    feedName: string;
    maxItems?: number;
    nowMs?: number;
  },
): RawFeedItemInput[] {
  if (!Array.isArray(payload)) {
    throw new Error('CheapShark API returned non-array JSON');
  }
  const maxItems = Math.max(1, opts.maxItems ?? 30);
  const items: RawFeedItemInput[] = [];

  for (const row of payload) {
    if (items.length >= maxItems) break;
    if (!row || typeof row !== 'object') continue;
    const r = row as Record<string, unknown>;
    if (String(r.isOnSale ?? '1') === '0') continue;

    const savings = Number(r.savings);
    const steamRatingCount = Number(r.steamRatingCount ?? 0);
    const metacriticScore = Number(r.metacriticScore ?? 0);
    if (!Number.isFinite(savings) || savings < 65) continue;
    if (steamRatingCount < 200 && metacriticScore < 75) continue;

    const title = String(r.title ?? '').trim();
    const dealId = String(r.dealID ?? '').trim();
    if (!title || !dealId || !isValidCheapSharkDealId(dealId)) continue;

    const salePrice = Number(r.salePrice);
    const normalPrice = Number(r.normalPrice);
    const safeSale = Number.isFinite(salePrice) && salePrice >= 0 ? salePrice : null;
    const safeNormal = Number.isFinite(normalPrice) && normalPrice > 0 ? normalPrice : null;
    const discountPct = Math.min(100, Math.round(savings));
    const storeId = String(r.storeID ?? '').trim();
    const merchant = CHEAPSHARK_STORES[storeId] ?? 'PC Game Store';
    const isFree = safeSale === 0;
    const steamPct = String(r.steamRatingPercent ?? '').trim();
    const steamText = String(r.steamRatingText ?? '').trim();
    const ratingNotes = [
      steamText && steamPct ? `Steam: ${steamText} (${steamPct}%, ${steamRatingCount} reviews)` : '',
      metacriticScore > 0 ? `Metacritic: ${metacriticScore}` : '',
    ].filter(Boolean);

    const lastChangeSec = Number(r.lastChange);
    const publishedAt =
      Number.isFinite(lastChangeSec) && lastChangeSec > 0
        ? new Date(lastChangeSec * 1000).toISOString()
        : undefined;

    const valueLabel =
      isFree && safeNormal
        ? `$0.00 (Reg $${safeNormal.toFixed(2)})`
        : isFree
          ? '$0.00 Free'
          : safeSale !== null && safeNormal !== null
            ? `$${safeSale.toFixed(2)} (Reg $${safeNormal.toFixed(2)})`
            : `${discountPct}% Off`;

    const redirectUrl = `https://www.cheapshark.com/redirect?dealID=${encodeURIComponent(decodeURIComponent(dealId))}`;

    items.push({
      feedId: opts.feedId,
      feedName: opts.feedName,
      feedCategoryHint: isFree ? 'FREEBIE' : 'COUPON',
      rawTitle: `${merchant}: ${title} (${discountPct}% Off)`,
      rawSummary: ratingNotes.join(' · ') || `PC game deal on ${merchant}.`,
      rawUrl: redirectUrl,
      publishedAt,
      nowMs: opts.nowMs,
      forcedLane: isFree ? 'FREEBIE' : 'COUPON',
      forcedSubCategory: 'DIGITAL',
      forcedMerchant: merchant,
      forcedSalePrice: safeSale,
      forcedOrigPrice: safeNormal,
      forcedDiscountPct: discountPct,
      forcedValueLabel: valueLabel,
      // CheapShark blocks automated redirect fetches; user browsers bounce straight to the store
      forcedDirectUrl: redirectUrl,
      forcedSourceUrl: redirectUrl,
      forcedLinkStatus: 'DIRECT',
    });
  }

  return items;
}

export function parseSteamSpecialsPayload(
  payload: unknown,
  opts: {
    feedId: string;
    feedName: string;
    maxItems?: number;
    nowMs?: number;
  },
): RawFeedItemInput[] {
  if (!payload || typeof payload !== 'object') {
    throw new Error('Steam API returned invalid JSON object');
  }
  const specials = (payload as { specials?: { items?: unknown } }).specials;
  if (!specials || !Array.isArray(specials.items)) {
    throw new Error('Steam API response missing specials.items array');
  }
  const maxItems = Math.max(1, opts.maxItems ?? 30);
  const items: RawFeedItemInput[] = [];

  for (const row of specials.items) {
    if (items.length >= maxItems) break;
    if (!row || typeof row !== 'object') continue;
    const r = row as Record<string, unknown>;
    const discountPct = Number(r.discount_percent ?? 0);
    if (!r.discounted || !Number.isFinite(discountPct) || discountPct < 50) continue;

    const id = Number(r.id);
    const name = String(r.name ?? '').trim();
    if (!Number.isInteger(id) || id <= 0 || !name) continue;

    const origCents = Number(r.original_price);
    const finalCents = Number(r.final_price);
    const origPrice = Number.isFinite(origCents) && origCents > 0 ? Number((origCents / 100).toFixed(2)) : null;
    const salePrice = Number.isFinite(finalCents) && finalCents >= 0 ? Number((finalCents / 100).toFixed(2)) : null;
    const isFree = salePrice === 0;
    const kind = Number(r.type) === 1 ? 'sub' : Number(r.type) === 2 ? 'bundle' : 'app';
    const expSec = Number(r.discount_expiration);
    const expiresAt =
      Number.isFinite(expSec) && expSec > 0 ? new Date(expSec * 1000).toISOString() : null;

    const valueLabel =
      isFree && origPrice
        ? `$0.00 (Reg $${origPrice.toFixed(2)})`
        : isFree
          ? '$0.00 Free'
          : salePrice !== null && origPrice !== null
            ? `$${salePrice.toFixed(2)} (Reg $${origPrice.toFixed(2)})`
            : `${Math.round(discountPct)}% Off`;

    const steamUrl = `https://store.steampowered.com/${kind}/${id}/`;

    items.push({
      feedId: opts.feedId,
      feedName: opts.feedName,
      feedCategoryHint: isFree ? 'FREEBIE' : 'COUPON',
      rawTitle: `Steam: ${name} (${Math.round(discountPct)}% Off)`,
      rawSummary: `Steam Featured Special — ${Math.round(discountPct)}% off${origPrice ? ` (Regular $${origPrice.toFixed(2)})` : ''}.`,
      rawUrl: `https://store.steampowered.com/${kind}/${id}`,
      expiresAt,
      nowMs: opts.nowMs,
      forcedLane: isFree ? 'FREEBIE' : 'COUPON',
      forcedSubCategory: 'DIGITAL',
      forcedMerchant: 'Steam',
      forcedSalePrice: salePrice,
      forcedOrigPrice: origPrice,
      forcedDiscountPct: Math.min(100, Math.round(discountPct)),
      forcedValueLabel: valueLabel,
      forcedDirectUrl: steamUrl,
      forcedSourceUrl: steamUrl,
      forcedLinkStatus: 'DIRECT',
    });
  }

  return items;
}

const EPIC_SLUG_RE = /^[a-z0-9][a-z0-9._-]{1,140}$/i;
const ALLOWED_EPIC_OFFER_TYPES = new Set(['', 'BASE_GAME', 'EDITION', 'BUNDLE']);

function normalizeEpicSlug(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw
    .trim()
    .replace(/^\/+|\/+$/g, '')
    .replace(/\/home$/i, '')
    .trim();
  if (!cleaned || cleaned === '[]') return null;
  return EPIC_SLUG_RE.test(cleaned) ? cleaned : null;
}

function extractEpicSlug(
  el: Record<string, unknown>,
  includeUrlSlug = true,
): string | null {
  const catalogNs = el.catalogNs as { mappings?: unknown } | undefined;
  const mappings = Array.isArray(catalogNs?.mappings) ? catalogNs.mappings : [];
  const productHome = mappings.find(
    (m) =>
      m &&
      typeof m === 'object' &&
      String((m as Record<string, unknown>).pageType ?? '') === 'productHome',
  ) as Record<string, unknown> | undefined;
  const fromHome = normalizeEpicSlug(productHome?.pageSlug);
  if (fromHome) return fromHome;

  const firstMapping = mappings[0] as Record<string, unknown> | undefined;
  const fromFirst = normalizeEpicSlug(firstMapping?.pageSlug);
  if (fromFirst) return fromFirst;

  const fromProductSlug = normalizeEpicSlug(el.productSlug);
  if (fromProductSlug) return fromProductSlug;

  if (includeUrlSlug) {
    return normalizeEpicSlug(el.urlSlug);
  }
  return null;
}

export function parseEpicFreeGamesPayload(
  payload: unknown,
  opts: {
    feedId: string;
    feedName: string;
    maxItems?: number;
    nowMs?: number;
  },
): RawFeedItemInput[] {
  if (!payload || typeof payload !== 'object') {
    throw new Error('Epic Games API returned invalid JSON object');
  }
  const elements = (
    payload as {
      data?: { Catalog?: { searchStore?: { elements?: unknown } } };
    }
  ).data?.Catalog?.searchStore?.elements;
  if (!Array.isArray(elements)) {
    throw new Error('Epic Games API response missing data.Catalog.searchStore.elements array');
  }

  const nowMs = opts.nowMs ?? Date.now();
  const maxItems = Math.max(1, opts.maxItems ?? 20);
  const items: RawFeedItemInput[] = [];

  for (const row of elements) {
    if (items.length >= maxItems) break;
    if (!row || typeof row !== 'object') continue;
    const el = row as Record<string, unknown>;

    const title = String(el.title ?? '').trim();
    if (!title) continue;

    // Inspect ONLY active promotionalOffers (skip upcomingPromotionalOffers)
    const promotions = el.promotions as { promotionalOffers?: unknown } | undefined;
    const groups = Array.isArray(promotions?.promotionalOffers)
      ? promotions.promotionalOffers
      : [];
    let activeOffer: Record<string, unknown> | null = null;
    for (const group of groups) {
      if (!group || typeof group !== 'object') continue;
      const offers = Array.isArray((group as Record<string, unknown>).promotionalOffers)
        ? ((group as Record<string, unknown>).promotionalOffers as unknown[])
        : [];
      for (const candidate of offers) {
        if (!candidate || typeof candidate !== 'object') continue;
        const o = candidate as Record<string, unknown>;
        const startMs = Date.parse(String(o.startDate ?? ''));
        const endMs = Date.parse(String(o.endDate ?? ''));
        if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) continue;
        if (nowMs < startMs || nowMs >= endMs) continue;
        const discountSetting = o.discountSetting as Record<string, unknown> | undefined;
        if (
          discountSetting &&
          discountSetting.discountPercentage !== undefined &&
          Number(discountSetting.discountPercentage) !== 0
        ) {
          continue;
        }
        activeOffer = o;
        break;
      }
      if (activeOffer) break;
    }
    if (!activeOffer) continue;

    const totalPrice = (el.price as { totalPrice?: Record<string, unknown> } | undefined)?.totalPrice;
    if (!totalPrice) continue;
    const discountPrice = Number(totalPrice.discountPrice);
    if (!Number.isFinite(discountPrice) || discountPrice !== 0) continue;

    const originalPriceCents = Number(totalPrice.originalPrice ?? 0);
    const urlSlug = String(el.urlSlug ?? '').trim();
    const realProductSlug = extractEpicSlug(el, false);
    const isRevealedMystery =
      /mysterygame/i.test(urlSlug) &&
      !/^mystery\s+game\b/i.test(title) &&
      Boolean(realProductSlug);

    // Skip permanently free-to-play games / demos (originalPrice === 0), except revealed mystery giveaways
    if ((!Number.isFinite(originalPriceCents) || originalPriceCents <= 0) && !isRevealedMystery) {
      continue;
    }

    const offerType = String(el.offerType ?? '').trim().toUpperCase();
    const isAllowedOfferType =
      ALLOWED_EPIC_OFFER_TYPES.has(offerType) || (offerType === 'OTHERS' && isRevealedMystery);
    if (!isAllowedOfferType) continue;

    const origPrice =
      Number.isFinite(originalPriceCents) && originalPriceCents > 0
        ? Number((originalPriceCents / 100).toFixed(2))
        : null;
    const slug = extractEpicSlug(el, true);
    const directUrl = slug
      ? `https://store.epicgames.com/en-US/p/${slug}`
      : 'https://store.epicgames.com/en-US/free-games';
    const valueLabel = origPrice
      ? `$0.00 (Reg $${origPrice.toFixed(2)})`
      : '$0.00 Free Game';

    items.push({
      feedId: opts.feedId,
      feedName: opts.feedName,
      feedCategoryHint: 'FREEBIE',
      rawTitle: title,
      rawSummary: String(el.description ?? '').trim() || 'Free to keep on Epic Games Store.',
      rawUrl: directUrl,
      publishedAt: String(activeOffer.startDate ?? '') || undefined,
      expiresAt: String(activeOffer.endDate ?? '') || null,
      nowMs,
      forcedLane: 'FREEBIE',
      forcedSubCategory: 'DIGITAL',
      forcedMerchant: 'Epic Games Store',
      forcedSalePrice: 0,
      forcedOrigPrice: origPrice,
      forcedDiscountPct: 100,
      forcedValueLabel: valueLabel,
      forcedDirectUrl: directUrl,
      forcedSourceUrl: directUrl,
      forcedLinkStatus: 'DIRECT',
    });
  }

  return items;
}

export type HttpFetchError = Error & {
  statusCode?: number;
  cfMitigated?: string | null;
  bodySnippet?: string;
  response?: Response;
};

async function fetchJsonWithGuard(
  url: string,
  fetchFn: typeof fetch,
): Promise<{ statusCode: number; payload: unknown }> {
  const guard = isAllowedFeedUrl(url);
  if (!guard.ok) throw new Error(guard.reason ?? 'Blocked feed URL');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const res = await fetchFn(url, {
      headers: {
        'User-Agent': JSON_FEED_USER_AGENT,
        Accept: 'application/json',
      },
      redirect: 'follow',
      signal: controller.signal,
    });
    if (res.url && !isAllowedFeedUrl(res.url).ok) {
      throw new Error('Feed redirect target blocked (private/loopback host)');
    }
    const text = await res.text();
    if (!res.ok) {
      const diag = formatHttpFailure(res, text);
      const err = new Error(diag.message) as HttpFetchError;
      err.statusCode = diag.statusCode;
      err.cfMitigated = diag.cfMitigated;
      err.bodySnippet = diag.bodySnippet;
      err.response = res;
      throw err;
    }
    let payload: unknown;
    try {
      payload = JSON.parse(text);
    } catch {
      throw new Error('API did not return valid JSON');
    }
    return { statusCode: res.status, payload };
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchGamerPowerDeals(
  feed: Pick<FeedConfig, 'id' | 'name' | 'url'>,
  opts: { includeExtras?: boolean; maxItems?: number; nowMs?: number; fetchFn?: typeof fetch } = {},
): Promise<{ items: RawFeedItemInput[]; statusCode: number }> {
  const { statusCode, payload } = await fetchJsonWithGuard(feed.url, opts.fetchFn ?? fetch);
  const items = parseGamerPowerPayload(payload, {
    feedId: feed.id,
    feedName: feed.name,
    includeExtras: opts.includeExtras,
    maxItems: opts.maxItems,
    nowMs: opts.nowMs,
  });
  return { items, statusCode };
}

export async function fetchCheapSharkDeals(
  feed: Pick<FeedConfig, 'id' | 'name' | 'url'>,
  opts: { maxItems?: number; nowMs?: number; fetchFn?: typeof fetch } = {},
): Promise<{ items: RawFeedItemInput[]; statusCode: number }> {
  const { statusCode, payload } = await fetchJsonWithGuard(feed.url, opts.fetchFn ?? fetch);
  const items = parseCheapSharkPayload(payload, {
    feedId: feed.id,
    feedName: feed.name,
    maxItems: opts.maxItems,
    nowMs: opts.nowMs,
  });
  return { items, statusCode };
}

export async function fetchSteamSpecialsDeals(
  feed: Pick<FeedConfig, 'id' | 'name' | 'url'>,
  opts: { maxItems?: number; nowMs?: number; fetchFn?: typeof fetch } = {},
): Promise<{ items: RawFeedItemInput[]; statusCode: number }> {
  const { statusCode, payload } = await fetchJsonWithGuard(feed.url, opts.fetchFn ?? fetch);
  const items = parseSteamSpecialsPayload(payload, {
    feedId: feed.id,
    feedName: feed.name,
    maxItems: opts.maxItems,
    nowMs: opts.nowMs,
  });
  return { items, statusCode };
}

export async function fetchEpicFreeGames(
  feed: Pick<FeedConfig, 'id' | 'name' | 'url'>,
  opts: { maxItems?: number; nowMs?: number; fetchFn?: typeof fetch } = {},
): Promise<{ items: RawFeedItemInput[]; statusCode: number }> {
  const { statusCode, payload } = await fetchJsonWithGuard(feed.url, opts.fetchFn ?? fetch);
  const items = parseEpicFreeGamesPayload(payload, {
    feedId: feed.id,
    feedName: feed.name,
    maxItems: opts.maxItems,
    nowMs: opts.nowMs,
  });
  return { items, statusCode };
}

export async function testJsonFeed(
  feedType: Exclude<FeedType, 'RSS'>,
  url: string,
  fetchFn: typeof fetch = fetch,
  includeExtras = false,
): Promise<{
  ok: boolean;
  statusCode?: number;
  cfMitigated?: string | null;
  bodySnippet?: string;
  itemCount: number;
  sampleTitles: string[];
  error?: string;
}> {
  try {
    const res =
      feedType === 'JSON_GAMERPOWER'
        ? await fetchGamerPowerDeals(
            { id: 'test-feed', name: 'GamerPower Giveaways', url },
            { includeExtras, maxItems: 50, fetchFn },
          )
        : feedType === 'JSON_STEAM_SPECIALS'
          ? await fetchSteamSpecialsDeals(
              { id: 'test-feed', name: 'Steam Specials (50%+ Off)', url },
              { maxItems: 50, fetchFn },
            )
          : feedType === 'JSON_EPIC'
            ? await fetchEpicFreeGames(
                { id: 'test-feed', name: 'Epic Games Freebies', url },
                { maxItems: 20, fetchFn },
              )
            : await fetchCheapSharkDeals(
                { id: 'test-feed', name: 'CheapShark PC Deals', url },
                { maxItems: 50, fetchFn },
              );
    return {
      ok: true,
      statusCode: res.statusCode,
      itemCount: res.items.length,
      sampleTitles: res.items.slice(0, 5).map((i) => i.rawTitle),
    };
  } catch (err) {
    const httpErr = err as HttpFetchError;
    return {
      ok: false,
      statusCode: httpErr.statusCode,
      cfMitigated: httpErr.cfMitigated ?? null,
      bodySnippet: httpErr.bodySnippet,
      itemCount: 0,
      sampleTitles: [],
      error: err instanceof Error ? err.message.slice(0, 280) : String(err).slice(0, 280),
    };
  }
}
