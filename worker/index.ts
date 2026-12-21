import { z } from 'zod';
import {
  AppSettingsPatchSchema,
  BackupPayloadSchema,
  CheapSharkIngestBodySchema,
  DealPatchSchema,
  DealQuerySchema,
  FeedCreateSchema,
  FeedPatchSchema,
  HttpUrlSchema,
  TrialCreateSchema,
  TrialPatchSchema,
  TrialStatusSchema,
  WatchRuleCreateSchema,
  WatchRulePatchSchema,
  WebhookTypeSchema,
} from '../shared/schemas.js';
import { TRAP_FLAGS, type HideTrapsConfig, type TrapFlag } from '../shared/types.js';
import { sendTestAlert } from '../server/alerts/notifier.js';
import { D1DealRepository } from '../server/db/d1Repository.js';
import type { ExecutionContextLike, ScheduledControllerLike } from '../server/db/d1Types.js';
import { seedDatabase } from '../server/db/seedCore.js';
import { ingestCheapSharkDeals } from '../server/ingest/cheapsharkIngest.js';
import { inferFeedTypeFromUrl } from '../server/ingest/jsonAdapters.js';
import { resolveDealLink } from '../server/ingest/linkResolver.js';
import { isAllowedFeedUrl } from '../server/ingest/urlNormalizer.js';
import {
  buildWorkerConfig,
  ensureStarterFeeds,
  getWorkerPublicAiStatus,
  runScheduledSync,
  syncFeedsWorker,
  testSingleFeedWorker,
  type WorkerEnv,
} from './sync.js';

export type { WorkerEnv };

const SyncBodySchema = z.object({ feedId: z.string().trim().min(1).max(120).optional(), force: z.boolean().optional() }).optional();
const SeedBodySchema = z.object({ reset: z.boolean().optional() }).optional();
const TestAlertBodySchema = z.object({ webhookType: WebhookTypeSchema.optional(), webhookUrl: HttpUrlSchema.optional() }).optional();

function jsonResponse(body: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...extraHeaders },
  });
}

function validationError(error: z.ZodError): Response {
  return jsonResponse(
    { error: 'Validation failed', issues: error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) },
    400,
  );
}

async function readJsonBody(request: Request): Promise<{ ok: true; data: unknown } | { ok: false; response: Response }> {
  const raw = await request.text();
  if (!raw.trim()) return { ok: true, data: undefined };
  try {
    return { ok: true, data: JSON.parse(raw) };
  } catch {
    return { ok: false, response: jsonResponse({ error: 'Invalid JSON request body' }, 400) };
  }
}

function parseHideTraps(raw: string | undefined): Partial<HideTrapsConfig> | undefined {
  if (raw === undefined) return undefined;
  const next: HideTrapsConfig = {
    NEW_LINE_PORTIN: false,
    BILL_CREDITS: false,
    TRADE_IN: false,
    YMMV: false,
    IN_STORE_ONLY: false,
    AUTO_RENEWS: false,
    MEMBERSHIP_REQUIRED: false,
    REBATE: false,
    SHIPPING_ONLY: false,
    EXPIRED: false,
  };
  const trimmed = raw.trim();
  if (!trimmed || trimmed.toLowerCase() === 'none') return next;
  const valid = new Set<string>(TRAP_FLAGS);
  for (const part of trimmed.split(',')) {
    const flag = part.trim().toUpperCase();
    if (valid.has(flag)) next[flag as TrapFlag] = true;
  }
  return next;
}

function isUniqueConstraintError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /UNIQUE constraint failed|SQLITE_CONSTRAINT_UNIQUE/i.test(msg);
}

export async function handleApiRequest(request: Request, env: WorkerEnv, fetchFn: typeof fetch = fetch): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '') || '/';
  const method = request.method.toUpperCase();
  const repo = new D1DealRepository(env.DB);
  const config = buildWorkerConfig(env);

  try {
    if (method === 'GET' && path === '/api/health') {
      await ensureStarterFeeds(repo);
      const [counts, feeds] = await Promise.all([repo.getCountsByLane(true), repo.listFeeds()]);
      return jsonResponse({
        ok: true,
        dbReady: true,
        dealCount: counts.ALL,
        activeFeeds: feeds.filter((f) => f.enabled).length,
        aiStatus: getWorkerPublicAiStatus(config),
      });
    }

    if (path === '/api/deals' && method === 'GET') {
      const parsed = DealQuerySchema.safeParse(Object.fromEntries(url.searchParams.entries()));
      if (!parsed.success) return validationError(parsed.error);
      const q = parsed.data;
      const [result, lastSyncedAt] = await Promise.all([
        repo.listDeals({
          lane: q.lane,
          subCategory: q.subCategory,
          sort: q.sort,
          q: q.q,
          savedOnly: q.savedOnly,
          includeDismissed: q.includeDismissed,
          hideTraps: parseHideTraps(q.hideTraps),
          minScore: q.minScore,
          minCommunityThumbs: q.minCommunityThumbs,
          qualityMode: q.qualityMode,
          limit: q.limit,
          offset: q.offset,
        }),
        repo.getMetaValue<string | null>('last_synced_at', null),
      ]);
      return jsonResponse({ ...result, lastSyncedAt });
    }

    const dealResolveMatch = /^\/api\/deals\/([^/]+)\/resolve$/.exec(path);
    if (dealResolveMatch && method === 'POST') {
      const id = decodeURIComponent(dealResolveMatch[1]);
      const result = await resolveDealLink(repo, id, { fetchFn });
      return result ? jsonResponse(result) : jsonResponse({ error: 'Deal not found' }, 404);
    }

    const dealMatch = /^\/api\/deals\/([^/]+)$/.exec(path);
    if (dealMatch) {
      const id = decodeURIComponent(dealMatch[1]);
      if (method === 'GET') {
        const deal = await repo.getDealById(id);
        return deal ? jsonResponse({ deal }) : jsonResponse({ error: 'Deal not found' }, 404);
      }
      if (method === 'PATCH') {
        const body = await readJsonBody(request);
        if (!body.ok) return body.response;
        const parsed = DealPatchSchema.safeParse(body.data);
        if (!parsed.success) return validationError(parsed.error);
        const deal = await repo.updateDealFlags(id, parsed.data);
        return deal ? jsonResponse({ deal }) : jsonResponse({ error: 'Deal not found' }, 404);
      }
    }

    if (path === '/api/sync' && method === 'POST') {
      const body = await readJsonBody(request);
      if (!body.ok) return body.response;
      const parsed = SyncBodySchema.safeParse(body.data);
      if (!parsed.success) return validationError(parsed.error);
      const summary = await syncFeedsWorker(repo, env, {
        feedId: parsed.data?.feedId,
        force: parsed.data?.force ?? true,
        maxFeeds: parsed.data?.feedId ? 1 : 12,
        maxItemsPerFeed: 25,
        runAi: config.aiProvider !== 'OFF',
        fetchFn,
      });
      return jsonResponse(summary);
    }

    if (path === '/api/sync/status' && method === 'GET') {
      const [lastSyncedAt, settings] = await Promise.all([
        repo.getMetaValue<string | null>('last_synced_at', null),
        repo.getSettings(),
      ]);
      return jsonResponse({
        syncing: false,
        lastSyncedAt,
        nextScheduledAt: settings.pollEnabled ? new Date(Date.now() + 30 * 60_000).toISOString() : null,
        pollEnabled: settings.pollEnabled,
      });
    }

    if (path === '/api/seed' && method === 'POST') {
      const body = await readJsonBody(request);
      if (!body.ok) return body.response;
      const parsed = SeedBodySchema.safeParse(body.data);
      if (!parsed.success) return validationError(parsed.error);
      const result = await seedDatabase(repo, { reset: parsed.data?.reset ?? false });
      return jsonResponse({ ok: true, ...result });
    }

    if (path === '/api/ingest/cheapshark' && method === 'POST') {
      const body = await readJsonBody(request);
      if (!body.ok) return body.response;
      const parsed = CheapSharkIngestBodySchema.safeParse(body.data);
      if (!parsed.success) return validationError(parsed.error);
      const result = await ingestCheapSharkDeals(repo, parsed.data.deals, {
        feedId: parsed.data.feedId,
      });
      return jsonResponse(result);
    }

    if (path === '/api/feeds') {
      if (method === 'GET') {
        await ensureStarterFeeds(repo);
        return jsonResponse({ feeds: await repo.listFeeds() });
      }
      if (method === 'POST') {
        const body = await readJsonBody(request);
        if (!body.ok) return body.response;
        const parsed = FeedCreateSchema.safeParse(body.data);
        if (!parsed.success) return validationError(parsed.error);
        const allowed = isAllowedFeedUrl(parsed.data.url);
        if (!allowed.ok) return jsonResponse({ error: allowed.reason ?? 'Feed URL is not allowed' }, 400);
        const feedType =
          parsed.data.feedType === 'RSS' ? inferFeedTypeFromUrl(parsed.data.url) : parsed.data.feedType;
        return jsonResponse({ feed: await repo.createFeed({ ...parsed.data, feedType }) }, 201);
      }
    }

    const feedTestMatch = /^\/api\/feeds\/([^/]+)\/test$/.exec(path);
    if (feedTestMatch && method === 'POST') {
      const feed = await repo.getFeedById(decodeURIComponent(feedTestMatch[1]));
      if (!feed) return jsonResponse({ error: 'Feed not found' }, 404);
      const settings = await repo.getSettings();
      const result = await testSingleFeedWorker(feed, fetchFn, settings.includeGameExtras);
      const nowIso = new Date().toISOString();
      if (result.ok) {
        await repo.updateFeed(feed.id, {
          status: feed.enabled ? 'OK' : 'DISABLED',
          lastOkAt: nowIso,
          lastError: null,
          consecutiveFailures: 0,
          nextRetryAt: null,
          lastItemCount: result.itemCount,
        });
      } else {
        await repo.updateFeed(feed.id, {
          status: 'ERROR',
          lastError: result.error ?? 'Feed test failed',
        });
      }
      return jsonResponse(result);
    }

    const feedMatch = /^\/api\/feeds\/([^/]+)$/.exec(path);
    if (feedMatch) {
      const id = decodeURIComponent(feedMatch[1]);
      if (method === 'PATCH') {
        const body = await readJsonBody(request);
        if (!body.ok) return body.response;
        const parsed = FeedPatchSchema.safeParse(body.data);
        if (!parsed.success) return validationError(parsed.error);
        if (parsed.data.url && !isAllowedFeedUrl(parsed.data.url).ok) {
          return jsonResponse({ error: isAllowedFeedUrl(parsed.data.url).reason ?? 'Feed URL is not allowed' }, 400);
        }
        const patch: Parameters<typeof repo.updateFeed>[1] = { ...parsed.data };
        if (parsed.data.enabled === false) patch.status = 'DISABLED';
        else if (parsed.data.enabled === true) {
          patch.status = 'OK';
          patch.nextRetryAt = null;
          patch.consecutiveFailures = 0;
        }
        const feed = await repo.updateFeed(id, patch);
        return feed ? jsonResponse({ feed }) : jsonResponse({ error: 'Feed not found' }, 404);
      }
      if (method === 'DELETE') {
        return (await repo.deleteFeed(id)) ? jsonResponse({ ok: true }) : jsonResponse({ error: 'Feed not found' }, 404);
      }
    }

    if (path === '/api/trials') {
      if (method === 'GET') {
        const rawStatus = url.searchParams.get('status')?.toUpperCase();
        let status;
        if (rawStatus) {
          const parsed = TrialStatusSchema.safeParse(rawStatus);
          if (!parsed.success) return validationError(parsed.error);
          status = parsed.data;
        }
        const [trials, expiringSoonCount] = await Promise.all([repo.listTrials(status), repo.countExpiringTrials(7)]);
        return jsonResponse({ trials, expiringSoonCount });
      }
      if (method === 'POST') {
        const body = await readJsonBody(request);
        if (!body.ok) return body.response;
        const parsed = TrialCreateSchema.safeParse(body.data);
        if (!parsed.success) return validationError(parsed.error);
        return jsonResponse({ trial: await repo.createTrial(parsed.data) }, 201);
      }
    }

    const trialMatch = /^\/api\/trials\/([^/]+)$/.exec(path);
    if (trialMatch) {
      const id = decodeURIComponent(trialMatch[1]);
      if (method === 'PATCH') {
        const body = await readJsonBody(request);
        if (!body.ok) return body.response;
        const parsed = TrialPatchSchema.safeParse(body.data);
        if (!parsed.success) return validationError(parsed.error);
        const trial = await repo.updateTrial(id, parsed.data);
        return trial ? jsonResponse({ trial }) : jsonResponse({ error: 'Trial not found' }, 404);
      }
      if (method === 'DELETE') {
        return (await repo.deleteTrial(id)) ? jsonResponse({ ok: true }) : jsonResponse({ error: 'Trial not found' }, 404);
      }
    }

    if (path === '/api/watch') {
      if (method === 'GET') return jsonResponse({ rules: await repo.listWatchRules() });
      if (method === 'POST') {
        const body = await readJsonBody(request);
        if (!body.ok) return body.response;
        const parsed = WatchRuleCreateSchema.safeParse(body.data);
        if (!parsed.success) return validationError(parsed.error);
        return jsonResponse({ rule: await repo.createWatchRule(parsed.data) }, 201);
      }
    }

    const watchMatch = /^\/api\/watch\/([^/]+)$/.exec(path);
    if (watchMatch) {
      const id = decodeURIComponent(watchMatch[1]);
      if (method === 'PATCH') {
        const body = await readJsonBody(request);
        if (!body.ok) return body.response;
        const parsed = WatchRulePatchSchema.safeParse(body.data);
        if (!parsed.success) return validationError(parsed.error);
        const rule = await repo.updateWatchRule(id, parsed.data);
        return rule ? jsonResponse({ rule }) : jsonResponse({ error: 'Watch rule not found' }, 404);
      }
      if (method === 'DELETE') {
        return (await repo.deleteWatchRule(id)) ? jsonResponse({ ok: true }) : jsonResponse({ error: 'Watch rule not found' }, 404);
      }
    }

    if (path === '/api/settings') {
      if (method === 'GET') {
        const [settings, lastBatch] = await Promise.all([
          repo.getSettings(),
          repo.getMetaValue<{ lastBatchAt: string | null; lastBatchCount: number; lastError: string | null }>(
            'ai_last_batch',
            { lastBatchAt: null, lastBatchCount: 0, lastError: null },
          ),
        ]);
        return jsonResponse({ settings, aiStatus: { ...getWorkerPublicAiStatus(config), ...lastBatch } });
      }
      if (method === 'PATCH') {
        const body = await readJsonBody(request);
        if (!body.ok) return body.response;
        const parsed = AppSettingsPatchSchema.safeParse(body.data);
        if (!parsed.success) return validationError(parsed.error);
        return jsonResponse({ settings: await repo.updateSettings(parsed.data) });
      }
    }

    if (path === '/api/alerts/test' && method === 'POST') {
      const body = await readJsonBody(request);
      if (!body.ok) return body.response;
      const parsed = TestAlertBodySchema.safeParse(body.data);
      if (!parsed.success) return validationError(parsed.error);
      const res = await sendTestAlert(repo, parsed.data ?? {}, config, fetchFn);
      return jsonResponse(res, res.ok ? 200 : 400);
    }

    if (path === '/api/backup/export' && method === 'GET') {
      const payload = await repo.exportBackup();
      const extra: Record<string, string> =
        url.searchParams.get('download') === '1'
          ? { 'Content-Disposition': 'attachment; filename="dropscout-backup.json"' }
          : {};
      return jsonResponse(payload, 200, extra);
    }

    if (path === '/api/backup/import' && method === 'POST') {
      const body = await readJsonBody(request);
      if (!body.ok) return body.response;
      const parsed = BackupPayloadSchema.safeParse(body.data);
      if (!parsed.success) return validationError(parsed.error);
      return jsonResponse({ ok: true, restored: await repo.importBackup(parsed.data) });
    }

    return jsonResponse({ error: 'API endpoint not found' }, 404);
  } catch (err) {
    if (isUniqueConstraintError(err)) return jsonResponse({ error: 'Resource already exists' }, 409);
    console.error('[DropScout Worker API Error]', err);
    return jsonResponse({ error: 'Internal server error' }, 500);
  }
}

export default {
  async fetch(request: Request, env: WorkerEnv): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) {
      return handleApiRequest(request, env);
    }
    return env.ASSETS.fetch(request);
  },
  async scheduled(_controller: ScheduledControllerLike, env: WorkerEnv, ctx: ExecutionContextLike): Promise<void> {
    const repo = new D1DealRepository(env.DB);
    ctx.waitUntil(runScheduledSync(repo, env));
  },
};
