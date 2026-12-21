import { Router } from 'express';
import { TrialCreateSchema, TrialPatchSchema, TrialStatusSchema } from '../../shared/schemas.js';
import type { DealRepository } from '../db/repositoryTypes.js';
import { getRouteParam, sendValidationError } from './validation.js';

export function createTrialsRouter(repo: DealRepository): Router {
  const router = Router();

  router.get('/', async (req, res) => {
    const rawStatus = typeof req.query.status === 'string' ? req.query.status.toUpperCase() : undefined;
    let status;
    if (rawStatus) {
      const parsed = TrialStatusSchema.safeParse(rawStatus);
      if (!parsed.success) {
        sendValidationError(res, parsed.error);
        return;
      }
      status = parsed.data;
    }
    const [trials, expiringSoonCount] = await Promise.all([
      repo.listTrials(status),
      repo.countExpiringTrials(7),
    ]);
    res.json({ trials, expiringSoonCount });
  });

  router.post('/', async (req, res) => {
    const parsed = TrialCreateSchema.safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }
    const trial = await repo.createTrial(parsed.data);
    res.status(201).json({ trial });
  });

  router.patch('/:id', async (req, res) => {
    const parsed = TrialPatchSchema.safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }
    const trial = await repo.updateTrial(getRouteParam(req.params.id), parsed.data);
    if (!trial) {
      res.status(404).json({ error: 'Trial not found' });
      return;
    }
    res.json({ trial });
  });

  router.delete('/:id', async (req, res) => {
    const ok = await repo.deleteTrial(getRouteParam(req.params.id));
    if (!ok) {
      res.status(404).json({ error: 'Trial not found' });
      return;
    }
    res.json({ ok: true });
  });

  return router;
}
