import {
  AI_PROVIDERS,
  type AiProvider,
  type AiStatus,
  type DealWithSources,
  type FeedConfig,
  type FeedType,
  type SyncSummary,
} from '../shared/types.js';
import { dispatchAlertsForDeals } from '../server/alerts/notifier.js';
import type { AppConfig } from '../server/config.js';
import type { AssetsFetcherLike, D1DatabaseLike } from '../server/db/d1Types.js';
import type { DealRepository } from '../server/db/repositoryTypes.js';
import { enrichTopDeals } from '../server/engine/aiEnricher.js';
import { findDuplicateDeal, mergeDealHit } from '../server/engine/deduper.js';
import { evaluateRawItem, type RawFeedItemInput } from '../server/engine/rulesEngine.js';
import { STARTER_FEEDS } from '../server/ingest/defaultFeeds.js';
import { formatHttpFailure, parseFeedXml } from '../server/ingest/feedXml.js';
import {
  fetchCheapSharkDeals,
  fetchEpicFreeGames,
  fetchGamerPowerDeals,
  fetchSteamSpecialsDeals,
  inferFeedTypeFromUrl,
  testJsonFeed,
  type HttpFetchError,
} from '../server/ingest/jsonAdapters.js';
import { isAllowedFeedUrl } from '../server/ingest/urlNormalizer.js';

export interface WorkerEnv {
  DB: D1DatabaseLike;
  ASSETS: AssetsFetcherLike;
  AI_PROVIDER?: string;
  OLLAMA_BASE_URL?: string;
  OLLAMA_MODEL?: string;
  GEMINI_API_KEY?: string;
  GEMINI_MODEL?: string;
  NTFY_TOPIC_URL?: string;
  DISCORD_WEBHOOK_URL?: string;
}

const FEED_USER_AGENT = 'DropScout/1.0 (+https://github.com/ksan408/dropscout)';
const FETCH_TIMEOUT_MS = 8_000;
const WORKER_SYNC_CONCURRENCY = 4;
const BACKOFF_MINUTES = [15, 30, 60, 120] as const;

export function buildWorkerConfig(env: WorkerEnv): AppConfig {
  const rawProvider = (env.AI_PROVIDER ?? 'OFF').trim().toUpperCase();
  const aiProvider: AiProvider = (AI_PROVIDERS as readonly string[]).includes(rawProvider)
    ? (rawProvider as AiProvider)
    : 'OFF';
  return {
    port: 0,
    host: '',
    dataDir: '',
    dbPath: '',
    aiProvider,
    ollamaBaseUrl: (env.OLLAMA_BASE_URL ?? 'http://localhost:11434').trim(),
    ollamaModel: (env.OLLAMA_MODEL ?? 'llama3.2').trim(),
    geminiApiKey: (env.GEMINI_API_KEY ?? '').trim(),
    geminiModel: (env.GEMINI_MODEL ?? 'gemini-2.5-flash').trim(),
    defaultNtfyUrl: (env.NTFY_TOPIC_URL ?? '').trim(),
    defaultDiscordUrl: (env.DISCORD_WEBHOOK_URL ?? '').trim(),
  };
}

export function getWorkerPublicAiStatus(config: AppConfig): AiStatus {
  if (config.aiProvider === 'OLLAMA') {
    return { provider: 'OLLAMA', configured: Boolean(config.ollamaBaseUrl), model: config.ollamaModel };
  }
  if (config.aiProvider === 'GEMINI') {
    return { provider: 'GEMINI', configured: config.geminiApiKey.length > 0, model: config.geminiModel };
  }
  return { provider: 'OFF', configured: false, model: null };
}

function formatError(err: unknown): string {
  if (err instanceof Error) {
    return err.name === 'AbortError' ? 'Timed out after 8s' : err.message.slice(0, 280);
  }
  return String(err).slice(0, 280);
}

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
  const idx = Math.min(BACKOFF_MINUTES.length - 1, Math.max(0, failures - 1));
  return BACKOFF_MINUTES[idx] * 60_000;
}

async function fetchXml(
  url: string,
  conditional: { etag?: string | null; lastModified?: string | null },
  fetchFn: typeof fetch,
) {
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
    if (res.url && !isAllowedFeedUrl(res.url).ok) {
      throw new Error('Feed redirect target blocked (private/loopback host)');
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
    return {
      notModified: false,
      statusCode: res.status,
      xml: await res.text(),
      etag: res.headers.get('etag'),
      lastModified: res.headers.get('last-modified'),
      res,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function ensureStarterFeeds(repo: DealRepository): Promise<void> {
  const feeds = await repo.listFeeds();
  if (feeds.length > 0) return;
  for (const feed of STARTER_FEEDS) {
    await repo.upsertFeed(feed);
  }
}

export async function testSingleFeedWorker(
  feedOrUrl: string | Pick<FeedConfig, 'url' | 'feedType'>,
  fetchFn: typeof fetch = fetch,
  includeExtras = false,
) {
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
    const fetched = await fetchXml(url, {}, fetchFn);
    const items = parseFeedXml(fetched.xml, 50);
    return {
      ok: true,
      statusCode: fetched.statusCode,
      itemCount: items.length,
      sampleTitles: items.slice(0, 5).map((i) => i.title),
    };
  } catch (err) {
    const httpErr = err as HttpFetchError;
    return {
      ok: false,
      statusCode: httpErr.statusCode,
      cfMitigated: httpErr.cfMitigated ?? null,
      bodySnippet: httpErr.bodySnippet,
      itemCount: 0,
      sampleTitles: [] as string[],
      error: formatError(err),
    };
  }
}

function isFeedDue(feed: FeedConfig, nowMs: number, force: boolean): boolean {
  if (!feed.enabled) return false;
  if (force) return true;
  if (feed.nextRetryAt && Date.parse(feed.nextRetryAt) > nowMs) return false;
  if (!feed.lastOkAt) return true;
  return nowMs - Date.parse(feed.lastOkAt) >= feed.pollIntervalMin * 60_000;
}

export function sortFeedsForPolling(feeds: FeedConfig[]): FeedConfig[] {
  return [...feeds].sort((a, b) => {
    const aFail = a.consecutiveFailures > 0 ? 1 : 0;
    const bFail = b.consecutiveFailures > 0 ? 1 : 0;
    if (aFail !== bFail) return aFail - bFail;
    if (aFail === 0) {
      // Healthy never-polled feeds go first, then oldest lastOkAt first
      if (!a.lastOkAt && b.lastOkAt) return -1;
      if (a.lastOkAt && !b.lastOkAt) return 1;
      return (a.lastOkAt ?? '').localeCompare(b.lastOkAt ?? '');
    }
    if (a.consecutiveFailures !== b.consecutiveFailures) {
      return a.consecutiveFailures - b.consecutiveFailures;
    }
    return (a.nextRetryAt ?? '').localeCompare(b.nextRetryAt ?? '');
  });
}

export async function syncFeedsWorker(
  repo: DealRepository,
  env: WorkerEnv,
  opts: {
    feedId?: string;
    force?: boolean;
    maxFeeds?: number;
    maxItemsPerFeed?: number;
    runAi?: boolean;
    fetchFn?: typeof fetch;
  } = {},
): Promise<SyncSummary> {
  const fetchFn = opts.fetchFn ?? fetch;
  const config = buildWorkerConfig(env);
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  await ensureStarterFeeds(repo);
  const [allFeeds, settings, watchRules, recentDeals] = await Promise.all([
    repo.listFeeds(),
    repo.getSettings(),
    repo.listWatchRules(),
    repo.findRecentDeals(new Date(nowMs - 48 * 3_600_000).toISOString()),
  ]);

  const eligible = opts.feedId
    ? allFeeds.filter((f) => f.id === opts.feedId && f.enabled)
    : sortFeedsForPolling(allFeeds.filter((f) => isFeedDue(f, nowMs, opts.force ?? true)));
  const targets = opts.maxFeeds ? eligible.slice(0, opts.maxFeeds) : eligible;
  const maxItems = opts.maxItemsPerFeed ?? 20;

  const pool: DealWithSources[] = [...recentDeals];
  const touched: DealWithSources[] = [];

  let added = 0;
  let merged = 0;
  let errors = 0;
  let cursor = 0;

  const processFeed = async (feed: FeedConfig) => {
    try {
      let rawInputs: RawFeedItemInput[] = [];
      let etag = feed.etag;
      let lastModified = feed.lastModified;
      const effectiveType: FeedType =
        feed.feedType === 'RSS' ? inferFeedTypeFromUrl(feed.url) : feed.feedType;

      if (effectiveType === 'JSON_GAMERPOWER') {
        const res = await fetchGamerPowerDeals(feed, {
          includeExtras: settings.includeGameExtras,
          maxItems,
          nowMs,
          fetchFn,
        });
        rawInputs = res.items;
      } else if (effectiveType === 'JSON_CHEAPSHARK') {
        const res = await fetchCheapSharkDeals(feed, { maxItems, nowMs, fetchFn });
        rawInputs = res.items;
      } else if (effectiveType === 'JSON_STEAM_SPECIALS') {
        const res = await fetchSteamSpecialsDeals(feed, { maxItems, nowMs, fetchFn });
        rawInputs = res.items;
      } else if (effectiveType === 'JSON_EPIC') {
        const res = await fetchEpicFreeGames(feed, { maxItems, nowMs, fetchFn });
        rawInputs = res.items;
      } else {
        const fetched = await fetchXml(feed.url, { etag: feed.etag, lastModified: feed.lastModified }, fetchFn);
        if (fetched.notModified) {
          await repo.updateFeed(feed.id, {
            status: 'OK',
            lastOkAt: nowIso,
            lastError: null,
            consecutiveFailures: 0,
            nextRetryAt: null,
          });
          console.log('[DropScout Sync]', feed.name, '304 Not Modified');
          return;
        }
        etag = fetched.etag;
        lastModified = fetched.lastModified;
        const parsed = parseFeedXml(fetched.xml, maxItems);
        rawInputs = parsed.map((item) => ({
          feedId: feed.id,
          feedName: feed.name,
          feedCategoryHint: feed.categoryHint,
          rawTitle: item.title,
          rawSummary: item.summary,
          rawHtml: item.rawHtml,
          rawUrl: item.link,
          origLink: item.origLink,
          publishedAt: item.publishedAt,
          communityScore: item.communityScore ?? null,
          nowMs,
        }));
      }

      let feedAdded = 0;
      let feedMerged = 0;
      for (const input of rawInputs) {
        const candidate = evaluateRawItem(input, watchRules);
        if (!candidate) continue;

        const dup = findDuplicateDeal(candidate, pool, 48);
        if (dup) {
          const updated = await repo.upsertDeal(mergeDealHit(dup, candidate, watchRules, nowMs));
          const idx = pool.findIndex((d) => d.id === updated.id);
          if (idx >= 0) pool[idx] = updated;
          if (updated.seenCount > dup.seenCount) {
            merged += 1;
            feedMerged += 1;
            touched.push(updated);
          }
        } else {
          const saved = await repo.upsertDeal(candidate);
          pool.unshift(saved);
          added += 1;
          feedAdded += 1;
          touched.push(saved);
        }
      }
      await repo.updateFeed(feed.id, {
        etag,
        lastModified,
        lastOkAt: nowIso,
        lastError: null,
        status: 'OK',
        consecutiveFailures: 0,
        nextRetryAt: null,
        lastItemCount: rawInputs.length,
      });
      console.log(
        '[DropScout Sync]',
        feed.name,
        `${effectiveType}: parsed=${rawInputs.length} added=${feedAdded} merged=${feedMerged}`,
      );
    } catch (err) {
      errors += 1;
      const failures = feed.consecutiveFailures + 1;
      const res = (err as { response?: Response }).response;
      const retryMs = res
        ? parseRetryAfterMs(res, failures)
        : BACKOFF_MINUTES[Math.min(BACKOFF_MINUTES.length - 1, failures - 1)] * 60_000;
      const message = formatError(err);
      console.warn('[DropScout Sync Error]', feed.name, message);
      await repo.updateFeed(feed.id, {
        status: failures >= 3 ? 'ERROR' : 'BACKOFF',
        consecutiveFailures: failures,
        lastError: message,
        nextRetryAt: new Date(nowMs + retryMs).toISOString(),
      });
    }
  };

  const workerCount = Math.min(WORKER_SYNC_CONCURRENCY, Math.max(1, targets.length));
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (cursor < targets.length) {
        const next = targets[cursor++];
        if (next) await processFeed(next);
      }
    }),
  );

  const aiRes = opts.runAi ? await enrichTopDeals(repo, config, fetchFn) : { enriched: 0 };
  const alertRes = await dispatchAlertsForDeals(repo, touched, config, fetchFn);
  await repo.setMetaValue('last_synced_at', nowIso);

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

export function runScheduledSync(repo: DealRepository, env: WorkerEnv, fetchFn?: typeof fetch): Promise<SyncSummary> {
  // Cloudflare Free plan allows 10 ms CPU per Cron invocation: poll at most 2 due feeds & 15 items each, no AI batch.
  return syncFeedsWorker(repo, env, {
    force: false,
    maxFeeds: 2,
    maxItemsPerFeed: 15,
    runAi: false,
    fetchFn,
  });
}
