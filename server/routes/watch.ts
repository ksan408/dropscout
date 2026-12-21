import { Router } from 'express';
import { WatchRuleCreateSchema, WatchRulePatchSchema } from '../../shared/schemas.js';
import type { DealRepository } from '../db/repositoryTypes.js';
import { getRouteParam, sendValidationError } from './validation.js';

export function createWatchRouter(repo: DealRepository): Router {
  const router = Router();

  router.get('/', async (_req, res) => {
    const rules = await repo.listWatchRules();
    res.json({ rules });
  });

  router.post('/', async (req, res) => {
    const parsed = WatchRuleCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }
    const rule = await repo.createWatchRule(parsed.data);
    res.status(201).json({ rule });
  });

  router.patch('/:id', async (req, res) => {
    const parsed = WatchRulePatchSchema.safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }
    const rule = await repo.updateWatchRule(getRouteParam(req.params.id), parsed.data);
    if (!rule) {
      res.status(404).json({ error: 'Watch rule not found' });
      return;
    }
    res.json({ rule });
  });

  router.delete('/:id', async (req, res) => {
    const ok = await repo.deleteWatchRule(getRouteParam(req.params.id));
    if (!ok) {
      res.status(404).json({ error: 'Watch rule not found' });
      return;
    }
    res.json({ ok: true });
  });

  return router;
}
