import { Router } from 'express';
import { z } from 'zod';
import { CheapSharkIngestBodySchema } from '../../shared/schemas.js';
import type { DealRepository } from '../db/repositoryTypes.js';
import { seedDatabase } from '../db/seed.js';
import { ingestCheapSharkDeals } from '../ingest/cheapsharkIngest.js';
import type { SyncCoordinator } from '../ingest/poller.js';
import { sendValidationError } from './validation.js';

const SyncBodySchema = z
  .object({
    feedId: z.string().trim().min(1).max(120).optional(),
    force: z.boolean().optional(),
  })
  .optional();

const SeedBodySchema = z.object({ reset: z.boolean().optional() }).optional();

export function createSyncRouter(repo: DealRepository, coordinator: SyncCoordinator): Router {
  const router = Router();

  router.post('/sync', async (req, res) => {
    const parsed = SyncBodySchema.safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }
    const summary = await coordinator.sync({
      feedId: parsed.data?.feedId,
      force: parsed.data?.force ?? true,
    });
    res.json(summary);
  });

  router.get('/sync/status', async (_req, res) => {
    const status = await coordinator.getStatus();
    res.json(status);
  });

  router.post('/seed', async (req, res) => {
    const parsed = SeedBodySchema.safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }
    const result = await seedDatabase(repo, { reset: parsed.data?.reset ?? false });
    res.json({ ok: true, ...result });
  });

  router.post('/ingest/cheapshark', async (req, res) => {
    const parsed = CheapSharkIngestBodySchema.safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }
    const result = await ingestCheapSharkDeals(repo, parsed.data.deals, {
      feedId: parsed.data.feedId,
    });
    res.json(result);
  });

  return router;
}
