import { Router } from 'express';
import { FeedCreateSchema, FeedPatchSchema } from '../../shared/schemas.js';
import type { DealRepository } from '../db/repositoryTypes.js';
import { testSingleFeed } from '../ingest/poller.js';
import { isAllowedFeedUrl } from '../ingest/urlNormalizer.js';
import { getRouteParam, sendValidationError } from './validation.js';

export function createFeedsRouter(repo: DealRepository): Router {
  const router = Router();

  router.get('/', async (_req, res) => {
    const feeds = await repo.listFeeds();
    res.json({ feeds });
  });

  router.post('/', async (req, res) => {
    const parsed = FeedCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }
    const allowed = isAllowedFeedUrl(parsed.data.url);
    if (!allowed.ok) {
      res.status(400).json({ error: allowed.reason ?? 'Feed URL is not allowed' });
      return;
    }
    const feed = await repo.createFeed(parsed.data);
    res.status(201).json({ feed });
  });

  router.patch('/:id', async (req, res) => {
    const parsed = FeedPatchSchema.safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }
    if (parsed.data.url) {
      const allowed = isAllowedFeedUrl(parsed.data.url);
      if (!allowed.ok) {
        res.status(400).json({ error: allowed.reason ?? 'Feed URL is not allowed' });
        return;
      }
    }
    const patch: Parameters<DealRepository['updateFeed']>[1] = { ...parsed.data };
    if (parsed.data.enabled === false) {
      patch.status = 'DISABLED';
    } else if (parsed.data.enabled === true) {
      patch.status = 'OK';
      patch.nextRetryAt = null;
      patch.consecutiveFailures = 0;
    }
    const feed = await repo.updateFeed(getRouteParam(req.params.id), patch);
    if (!feed) {
      res.status(404).json({ error: 'Feed not found' });
      return;
    }
    res.json({ feed });
  });

  router.delete('/:id', async (req, res) => {
    const ok = await repo.deleteFeed(getRouteParam(req.params.id));
    if (!ok) {
      res.status(404).json({ error: 'Feed not found' });
      return;
    }
    res.json({ ok: true });
  });

  router.post('/:id/test', async (req, res) => {
    const feed = await repo.getFeedById(getRouteParam(req.params.id));
    if (!feed) {
      res.status(404).json({ error: 'Feed not found' });
      return;
    }
    const result = await testSingleFeed(feed.url);
    res.json(result);
  });

  return router;
}
