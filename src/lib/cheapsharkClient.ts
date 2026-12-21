import { ingestCheapSharkApi, type CheapSharkIngestPayloadItem } from './api.js';

export const DEFAULT_CHEAPSHARK_API_URL =
  'https://www.cheapshark.com/api/1.0/deals?pageSize=30&steamRating=80&onSale=1';

const COOLDOWN_MS = 5 * 60_000;
let lastBrowserSyncMs = 0;

export function resetCheapSharkClientCooldown(): void {
  lastBrowserSyncMs = 0;
}

export function filterClientCheapSharkDeals(raw: unknown): CheapSharkIngestPayloadItem[] {
  if (!Array.isArray(raw)) return [];
  const filtered: CheapSharkIngestPayloadItem[] = [];

  for (const row of raw) {
    if (filtered.length >= 40) break;
    if (!row || typeof row !== 'object') continue;
    const r = row as Record<string, unknown>;
    if (String(r.isOnSale ?? '1') === '0') continue;

    const savings = Number(r.savings);
    const steamRatingCount = Number(r.steamRatingCount ?? 0);
    const metacriticScore = Number(r.metacriticScore ?? 0);
    if (!Number.isFinite(savings) || savings < 65) continue;
    if (steamRatingCount < 200 && metacriticScore < 75) continue;

    const title = String(r.title ?? '').trim();
    const dealID = String(r.dealID ?? '').trim();
    if (!title || !/^[A-Za-z0-9%+/=_-]{4,120}$/.test(dealID)) continue;

    filtered.push({
      title: title.slice(0, 200),
      dealID,
      storeID: String(r.storeID ?? '1').trim().slice(0, 16) || '1',
      salePrice: typeof r.salePrice === 'number' ? r.salePrice : String(r.salePrice ?? '0'),
      normalPrice: typeof r.normalPrice === 'number' ? r.normalPrice : String(r.normalPrice ?? '0'),
      savings: typeof r.savings === 'number' ? r.savings : String(r.savings ?? '0'),
      isOnSale: String(r.isOnSale ?? '1'),
      metacriticScore:
        r.metacriticScore !== undefined && r.metacriticScore !== null
          ? String(r.metacriticScore)
          : undefined,
      steamRatingPercent:
        r.steamRatingPercent !== undefined && r.steamRatingPercent !== null
          ? String(r.steamRatingPercent)
          : undefined,
      steamRatingText:
        typeof r.steamRatingText === 'string' ? r.steamRatingText.slice(0, 80) : null,
      steamRatingCount:
        r.steamRatingCount !== undefined && r.steamRatingCount !== null
          ? String(r.steamRatingCount)
          : undefined,
      lastChange:
        typeof r.lastChange === 'number' || typeof r.lastChange === 'string'
          ? r.lastChange
          : undefined,
    });
  }

  return filtered;
}

export interface BrowserCheapSharkSyncResult {
  ok: boolean;
  skippedCooldown?: boolean;
  parsed: number;
  added: number;
  merged: number;
  error?: string;
}

export async function syncCheapSharkFromBrowser(opts: {
  feedId?: string;
  url?: string;
  ignoreCooldown?: boolean;
  fetchFn?: typeof fetch;
} = {}): Promise<BrowserCheapSharkSyncResult> {
  const now = Date.now();
  if (!opts.ignoreCooldown && now - lastBrowserSyncMs < COOLDOWN_MS) {
    return { ok: true, skippedCooldown: true, parsed: 0, added: 0, merged: 0 };
  }

  const targetUrl =
    opts.url && /^https:\/\/(?:www\.)?cheapshark\.com\/api\//i.test(opts.url)
      ? opts.url
      : DEFAULT_CHEAPSHARK_API_URL;
  const fetchFn = opts.fetchFn ?? fetch;

  try {
    const res = await fetchFn(targetUrl, {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) {
      return {
        ok: false,
        parsed: 0,
        added: 0,
        merged: 0,
        error: `Browser CheapShark fetch failed (HTTP ${res.status})`,
      };
    }
    const raw: unknown = await res.json();
    const deals = filterClientCheapSharkDeals(raw);
    const ingested = await ingestCheapSharkApi({
      feedId: opts.feedId,
      deals,
    });
    lastBrowserSyncMs = Date.now();
    return {
      ok: true,
      parsed: ingested.parsed,
      added: ingested.added,
      merged: ingested.merged,
    };
  } catch (err) {
    return {
      ok: false,
      parsed: 0,
      added: 0,
      merged: 0,
      error: err instanceof Error ? err.message : 'Browser CheapShark fallback failed',
    };
  }
}
