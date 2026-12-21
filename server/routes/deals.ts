import { Router } from 'express';
import { DealPatchSchema, DealQuerySchema } from '../../shared/schemas.js';
import { TRAP_FLAGS, type HideTrapsConfig, type TrapFlag } from '../../shared/types.js';
import type { DealRepository } from '../db/repositoryTypes.js';
import { resolveDealLink } from '../ingest/linkResolver.js';
import { getRouteParam, sendValidationError } from './validation.js';

function parseHideTrapsQuery(raw: string | undefined): Partial<HideTrapsConfig> | undefined {
  if (raw === undefined) return undefined;
  const trimmed = raw.trim();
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
  if (!trimmed || trimmed.toLowerCase() === 'none') return next;
  const valid = new Set<string>(TRAP_FLAGS);
  for (const part of trimmed.split(',')) {
    const flag = part.trim().toUpperCase();
    if (valid.has(flag)) next[flag as TrapFlag] = true;
  }
  return next;
}

export function createDealsRouter(repo: DealRepository): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    const parsed = DealQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }
    const q = parsed.data;
    const [result, lastSyncedAt] = await Promise.all([
      repo.listDeals({
        lane: q.lane,
        subCategory: q.subCategory,
        sort: q.sort,
        q: q.q,
        savedOnly: q.savedOnly,
        includeDismissed: q.includeDismissed,
        hideTraps: parseHideTrapsQuery(q.hideTraps),
        minScore: q.minScore,
        minCommunityThumbs: q.minCommunityThumbs,
        qualityMode: q.qualityMode,
        limit: q.limit,
        offset: q.offset,
      }),
      repo.getMetaValue<string | null>('last_synced_at', null),
    ]);
    res.json({ ...result, lastSyncedAt });
  });

  router.post('/:id/resolve', async (req, res) => {
    const result = await resolveDealLink(repo, getRouteParam(req.params.id));
    if (!result) {
      res.status(404).json({ error: 'Deal not found' });
      return;
    }
    res.json(result);
  });

  router.get('/:id', async (req, res) => {
    const deal = await repo.getDealById(getRouteParam(req.params.id));
    if (!deal) {
      res.status(404).json({ error: 'Deal not found' });
      return;
    }
    res.json({ deal });
  });

  router.patch('/:id', async (req, res) => {
    const parsed = DealPatchSchema.safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }
    const deal = await repo.updateDealFlags(getRouteParam(req.params.id), parsed.data);
    if (!deal) {
      res.status(404).json({ error: 'Deal not found' });
      return;
    }
    res.json({ deal });
  });

  return router;
}
