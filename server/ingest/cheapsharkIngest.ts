import type { DealWithSources } from '../../shared/types.js';
import type { DealRepository } from '../db/repositoryTypes.js';
import { findDuplicateDeal, mergeDealHit } from '../engine/deduper.js';
import { evaluateRawItem } from '../engine/rulesEngine.js';
import { parseCheapSharkPayload } from './jsonAdapters.js';

export interface CheapSharkIngestResult {
  ok: true;
  parsed: number;
  added: number;
  merged: number;
  feedId: string | null;
}

export async function ingestCheapSharkDeals(
  repo: DealRepository,
  deals: unknown[],
  opts: { feedId?: string; nowMs?: number } = {},
): Promise<CheapSharkIngestResult> {
  const nowMs = opts.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const [feeds, watchRules, recentDeals] = await Promise.all([
    repo.listFeeds(),
    repo.listWatchRules(),
    repo.findRecentDeals(new Date(nowMs - 48 * 3_600_000).toISOString()),
  ]);

  const targetFeed =
    (opts.feedId ? feeds.find((f) => f.id === opts.feedId) : undefined) ??
    feeds.find((f) => f.feedType === 'JSON_CHEAPSHARK') ??
    feeds.find((f) => f.url.toLowerCase().includes('cheapshark.com'));

  const feedId = targetFeed?.id ?? 'feed-cheapshark';
  const feedName = targetFeed?.name ?? 'CheapShark PC Deals';

  // Server-side re-validation of ratings/savings filter regardless of client payload
  const parsed = parseCheapSharkPayload(deals, {
    feedId,
    feedName,
    maxItems: 40,
    nowMs,
  });

  const pool: DealWithSources[] = [...recentDeals];
  let added = 0;
  let merged = 0;

  for (const input of parsed) {
    const candidate = evaluateRawItem(input, watchRules);
    if (!candidate) continue;

    const dup = findDuplicateDeal(candidate, pool, 48);
    if (dup) {
      const updated = await repo.upsertDeal(mergeDealHit(dup, candidate, watchRules, nowMs));
      const idx = pool.findIndex((d) => d.id === updated.id);
      if (idx >= 0) pool[idx] = updated;
      if (updated.seenCount > dup.seenCount) merged += 1;
    } else {
      const saved = await repo.upsertDeal(candidate);
      pool.unshift(saved);
      added += 1;
    }
  }

  if (targetFeed) {
    await repo.updateFeed(targetFeed.id, {
      status: targetFeed.enabled ? 'OK' : 'DISABLED',
      lastOkAt: nowIso,
      lastError: null,
      consecutiveFailures: 0,
      nextRetryAt: null,
      lastItemCount: parsed.length,
    });
  }
  await repo.setMetaValue('last_synced_at', nowIso);

  return {
    ok: true,
    parsed: parsed.length,
    added,
    merged,
    feedId: targetFeed?.id ?? null,
  };
}
