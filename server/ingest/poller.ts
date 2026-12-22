import Parser from 'rss-parser';
import type { DealWithSources, FeedConfig, FeedType, SyncSummary } from '../../shared/types.js';
import { dispatchAlertsForDeals } from '../alerts/notifier.js';
import type { AppConfig } from '../config.js';
import type { DealRepository } from '../db/repositoryTypes.js';
import { enrichTopDeals } from '../engine/aiEnricher.js';
import { findDuplicateDeal, mergeDealHit } from '../engine/deduper.js';
import { evaluateRawItem, type RawFeedItemInput } from '../engine/rulesEngine.js';
import {
  deriveFallbackTitleFromText,
  extractCommunityScore,
  formatHttpFailure,
  validateXmlFeedBody,
} from './feedXml.js';
import {
  fetchCheapSharkDeals,
  fetchEpicFreeGames,
  fetchGamerPowerDeals,
  fetchSteamSpecialsDeals,
  inferFeedTypeFromUrl,
  testJsonFeed,
  type HttpFetchError,
} from './jsonAdapters.js';
import { extractHostname, isAllowedFeedUrl } from './urlNormalizer.js';

export const FEED_USER_AGENT = 'DropScout/1.0 (+https://github.com/ksan408/dropscout)';
const FETCH_TIMEOUT_MS = 10_000;
const GLOBAL_CONCURRENCY = 3;
const PER_HOST_SPACING_MS = 1_500;
const BACKOFF_MINUTES = [15, 30, 60, 120] as const;

const parser = new Parser({ timeout: FETCH_TIMEOUT_MS });

function parseRetryAfterMs(res: Response, failures: number): number {
  const retryAfter = res.headers.get('retry-after');
  if (retryAfter) {
    const secs = Number(retryAfter);
    if (Number.isFinite(secs) && secs > 0) {
      return Math.min(120 * 60_000, Math.max(60_000, secs * 1000));
    }
    const dateMs = Date.parse(retryAfter);
    if (Number.isFinite(dateMs)) {
      return Math.min(120 * 60_000, Math.max(60_000, dateMs - Date.now()));
    }
  }
  const rlReset = res.headers.get('x-ratelimit-reset');
  if (rlReset) {
    const secs = Number(rlReset);
    if (Number.isFinite(secs) && secs > 0 && secs < 10_000) {
      return Math.min(120 * 60_000, Math.max(60_000, secs * 1000));
    }
  }
  const idx = Math.min(BACKOFF_MINUTES.length - 1, Math.max(0, failures - 1));
  return BACKOFF_MINUTES[idx] * 60_000;
}

function formatError(err: unknown): string {
  if (err instanceof Error) {
    if (err.name === 'AbortError') return 'Timed out after 10s';
    return err.message.slice(0, 280);
  }
  return String(err).slice(0, 280);
}

async function fetchFeedXml(
  url: string,
  conditional: { etag?: string | null; lastModified?: string | null } = {},
  fetchFn: typeof fetch = fetch,
): Promise<{
  notModified: boolean;
  statusCode: number;
  xml: string;
  etag: string | null;
  lastModified: string | null;
  res: Response;
}> {
  const guard = isAllowedFeedUrl(url);
  if (!guard.ok) throw new Error(guard.reason ?? 'Blocked feed URL');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  try {
    const headers: Record<string, string> = {
      'User-Agent': FEED_USER_AGENT,
      Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.5',
    };
    if (conditional.etag) headers['If-None-Match'] = conditional.etag;
    if (conditional.lastModified) headers['If-Modified-Since'] = conditional.lastModified;

    const res = await fetchFn(url, { headers, redirect: 'follow', signal: controller.signal });
    if (res.url) {
      const finalGuard = isAllowedFeedUrl(res.url);
      if (!finalGuard.ok) throw new Error('Feed redirect target blocked (private/loopback host)');
    }
    if (res.status === 304) {
      return {
        notModified: true,
        statusCode: 304,
        xml: '',
        etag: res.headers.get('etag') ?? conditional.etag ?? null,
        lastModified: res.headers.get('last-modified') ?? conditional.lastModified ?? null,
        res,
      };
    }
    if (!res.ok) {
      const bodyText = await res.text().catch(() => '');
      const diag = formatHttpFailure(res, bodyText);
      const err = new Error(diag.message) as HttpFetchError;
      err.statusCode = diag.statusCode;
      err.cfMitigated = diag.cfMitigated;
      err.bodySnippet = diag.bodySnippet;
      err.response = res;
      throw err;
    }
    const xml = await res.text();
    return {
      notModified: false,
      statusCode: res.status,
      xml,
      etag: res.headers.get('etag'),
      lastModified: res.headers.get('last-modified'),
      res,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function testSingleFeed(
  feedOrUrl: string | Pick<FeedConfig, 'url' | 'feedType'>,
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
  const url = typeof feedOrUrl === 'string' ? feedOrUrl : feedOrUrl.url;
  const resolvedType: FeedType =
    typeof feedOrUrl === 'string'
      ? inferFeedTypeFromUrl(url)
      : feedOrUrl.feedType ?? inferFeedTypeFromUrl(url);

  if (
    resolvedType === 'JSON_GAMERPOWER' ||
    resolvedType === 'JSON_CHEAPSHARK' ||
    resolvedType === 'JSON_STEAM_SPECIALS' ||
    resolvedType === 'JSON_EPIC'
  ) {
    return testJsonFeed(resolvedType, url, fetchFn, includeExtras);
  }

  try {
    const fetched = await fetchFeedXml(url, {}, fetchFn);
    const cleanXml = validateXmlFeedBody(fetched.xml);
    const parsed = await parser.parseString(cleanXml);
    const items = parsed.items ?? [];
    return {
      ok: true,
      statusCode: fetched.statusCode,
      itemCount: items.length,
      sampleTitles: items
        .slice(0, 5)
        .map((i) => (i.title ?? '').trim() || deriveFallbackTitleFromText(i.contentSnippet ?? i.content ?? i.summary ?? ''))
        .filter(Boolean),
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
      error: formatError(err),
    };
  }
}

export class SyncCoordinator {
  private activePromise: Promise<SyncSummary> | null = null;
  private scheduler: NodeJS.Timeout | null = null;
  private readonly hostChains = new Map<string, Promise<void>>();
  private readonly hostLastRun = new Map<string, number>();

  constructor(
    private readonly repo: DealRepository,
    private readonly config: AppConfig,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  private async runWithHostPacing<T>(url: string, task: () => Promise<T>): Promise<T> {
    const host = extractHostname(url) ?? 'unknown';
    const prev = this.hostChains.get(host) ?? Promise.resolve();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.hostChains.set(host, prev.then(() => gate));
    await prev;
    try {
      const waitMs = PER_HOST_SPACING_MS - (Date.now() - (this.hostLastRun.get(host) ?? 0));
      if (waitMs > 0) await new Promise((r) => setTimeout(r, waitMs));
      this.hostLastRun.set(host, Date.now());
      return await task();
    } finally {
      release();
    }
  }

  private isFeedDue(feed: FeedConfig, nowMs: number, force: boolean): boolean {
    if (!feed.enabled) return false;
    if (force) return true;
    if (feed.nextRetryAt && Date.parse(feed.nextRetryAt) > nowMs) return false;
    if (!feed.lastOkAt) return true;
    return nowMs - Date.parse(feed.lastOkAt) >= feed.pollIntervalMin * 60_000;
  }

  async getStatus() {
    const [lastSyncedAt, settings] = await Promise.all([
      this.repo.getMetaValue<string | null>('last_synced_at', null),
      this.repo.getSettings(),
    ]);
    const nextScheduledAt = settings.pollEnabled
      ? new Date(Date.now() + 15 * 60_000).toISOString()
      : null;
    return { syncing: this.activePromise !== null, lastSyncedAt, nextScheduledAt, pollEnabled: settings.pollEnabled };
  }

  async sync(opts: { feedId?: string; force?: boolean } = {}): Promise<SyncSummary> {
    if (this.activePromise) return this.activePromise;
    this.activePromise = this.executeSync(opts).finally(() => {
      this.activePromise = null;
    });
    return this.activePromise;
  }

  private async executeSync(opts: { feedId?: string; force?: boolean }): Promise<SyncSummary> {
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const [allFeeds, settings, watchRules, recentDeals] = await Promise.all([
      this.repo.listFeeds(),
      this.repo.getSettings(),
      this.repo.listWatchRules(),
      this.repo.findRecentDeals(new Date(nowMs - 48 * 3_600_000).toISOString()),
    ]);
    const targets = opts.feedId
      ? allFeeds.filter((f) => f.id === opts.feedId && f.enabled)
      : allFeeds
          .filter((f) => this.isFeedDue(f, nowMs, opts.force ?? true))
          .sort((a, b) => (a.consecutiveFailures > 0 ? 1 : 0) - (b.consecutiveFailures > 0 ? 1 : 0));

    const pool: DealWithSources[] = [...recentDeals];
    const touchedDeals: DealWithSources[] = [];

    let added = 0;
    let merged = 0;
    let errors = 0;
    let cursor = 0;

    const worker = async () => {
      while (cursor < targets.length) {
        const feed = targets[cursor++];
        try {
          let rawInputs: RawFeedItemInput[] = [];
          let etag = feed.etag;
          let lastModified = feed.lastModified;
          const effectiveType: FeedType =
            feed.feedType === 'RSS' ? inferFeedTypeFromUrl(feed.url) : feed.feedType;

          if (effectiveType === 'JSON_GAMERPOWER') {
            const res = await this.runWithHostPacing(feed.url, () =>
              fetchGamerPowerDeals(feed, {
                includeExtras: settings.includeGameExtras,
                maxItems: 40,
                nowMs,
                fetchFn: this.fetchFn,
              }),
            );
            rawInputs = res.items;
          } else if (effectiveType === 'JSON_CHEAPSHARK') {
            const res = await this.runWithHostPacing(feed.url, () =>
              fetchCheapSharkDeals(feed, { maxItems: 40, nowMs, fetchFn: this.fetchFn }),
            );
            rawInputs = res.items;
          } else if (effectiveType === 'JSON_STEAM_SPECIALS') {
            const res = await this.runWithHostPacing(feed.url, () =>
              fetchSteamSpecialsDeals(feed, { maxItems: 40, nowMs, fetchFn: this.fetchFn }),
            );
            rawInputs = res.items;
          } else if (effectiveType === 'JSON_EPIC') {
            const res = await this.runWithHostPacing(feed.url, () =>
              fetchEpicFreeGames(feed, { maxItems: 20, nowMs, fetchFn: this.fetchFn }),
            );
            rawInputs = res.items;
          } else {
            const fetched = await this.runWithHostPacing(feed.url, () =>
              fetchFeedXml(feed.url, { etag: feed.etag, lastModified: feed.lastModified }, this.fetchFn),
            );
            if (fetched.notModified) {
              await this.repo.updateFeed(feed.id, {
                status: 'OK',
                lastOkAt: nowIso,
                lastError: null,
                consecutiveFailures: 0,
                nextRetryAt: null,
              });
              continue;
            }
            etag = fetched.etag;
            lastModified = fetched.lastModified;
            const cleanXml = validateXmlFeedBody(fetched.xml);
            const parsed = await parser.parseString(cleanXml);
            const items = (parsed.items ?? []).slice(0, 40);
            rawInputs = items
              .map((item) => {
                const rawObj = item as unknown as Record<string, unknown>;
                const encoded = String(rawObj['content:encoded'] ?? '');
                const origLinkRaw = String(rawObj['feedburner:origLink'] ?? '').trim();
                const htmlOrText = [encoded, item.content ?? '', item.summary ?? ''].filter(Boolean).join('\n');
                const fallbackSummary = item.contentSnippet ?? item.content ?? item.summary ?? '';
                return {
                  feedId: feed.id,
                  feedName: feed.name,
                  feedCategoryHint: feed.categoryHint,
                  rawTitle: (item.title ?? '').trim() || deriveFallbackTitleFromText(fallbackSummary),
                  rawSummary: fallbackSummary,
                  rawHtml: htmlOrText,
                  rawUrl: item.link ?? item.guid ?? '',
                  origLink: origLinkRaw || undefined,
                  publishedAt: item.isoDate ?? item.pubDate,
                  communityScore: extractCommunityScore(htmlOrText),
                  nowMs,
                };
              })
              .filter((i) => i.rawUrl && i.rawTitle);
          }

          for (const input of rawInputs) {
            const candidate = evaluateRawItem(input, watchRules);
            if (!candidate) continue;

            const dup = findDuplicateDeal(candidate, pool, 48);
            if (dup) {
              const updated = await this.repo.upsertDeal(mergeDealHit(dup, candidate, watchRules, nowMs));
              const idx = pool.findIndex((d) => d.id === updated.id);
              if (idx >= 0) pool[idx] = updated;
              if (updated.seenCount > dup.seenCount) {
                merged += 1;
                touchedDeals.push(updated);
              }
            } else {
              const saved = await this.repo.upsertDeal(candidate);
              pool.unshift(saved);
              added += 1;
              touchedDeals.push(saved);
            }
          }
          await this.repo.updateFeed(feed.id, {
            etag,
            lastModified,
            lastOkAt: nowIso,
            lastError: null,
            status: 'OK',
            consecutiveFailures: 0,
            nextRetryAt: null,
            lastItemCount: rawInputs.length,
          });
        } catch (err) {
          errors += 1;
          const failures = feed.consecutiveFailures + 1;
          const res = (err as { response?: Response }).response;
          const retryMs = res
            ? parseRetryAfterMs(res, failures)
            : BACKOFF_MINUTES[Math.min(BACKOFF_MINUTES.length - 1, failures - 1)] * 60_000;
          await this.repo.updateFeed(feed.id, {
            status: failures >= 3 ? 'ERROR' : 'BACKOFF',
            consecutiveFailures: failures,
            lastError: formatError(err),
            nextRetryAt: new Date(nowMs + retryMs).toISOString(),
          });
        }
      }
    };

    const workers = Array.from({ length: Math.min(GLOBAL_CONCURRENCY, Math.max(1, targets.length)) }, () =>
      worker(),
    );
    await Promise.all(workers);

    const aiRes = await enrichTopDeals(this.repo, this.config, this.fetchFn);
    const alertRes = await dispatchAlertsForDeals(this.repo, touchedDeals, this.config, this.fetchFn);
    await this.repo.setMetaValue('last_synced_at', nowIso);

    return {
      syncedAt: nowIso,
      feedsChecked: targets.length,
      added,
      merged,
      errors,
      aiEnriched: aiRes.enriched,
      alertsSent: alertRes.sent,
    };
  }

  startScheduler(): void {
    if (this.scheduler) return;
    this.scheduler = setInterval(() => {
      void this.repo.getSettings().then((settings) => {
        if (settings.pollEnabled && !this.activePromise) {
          return this.sync({ force: false });
        }
        return undefined;
      });
    }, 60_000);
    this.scheduler.unref?.();
  }

  stopScheduler(): void {
    if (this.scheduler) {
      clearInterval(this.scheduler);
      this.scheduler = null;
    }
  }

  refreshSchedule(): void {
    if (!this.scheduler) this.startScheduler();
  }
}
