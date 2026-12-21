import { Router } from 'express';
import { z } from 'zod';
import {
  AppSettingsPatchSchema,
  BackupPayloadSchema,
  HttpUrlSchema,
  WebhookTypeSchema,
} from '../../shared/schemas.js';
import { sendTestAlert } from '../alerts/notifier.js';
import { getPublicAiStatus, type AppConfig } from '../config.js';
import type { DealRepository } from '../db/repositoryTypes.js';
import type { SyncCoordinator } from '../ingest/poller.js';
import { sendValidationError } from './validation.js';

const TestAlertBodySchema = z
  .object({
    webhookType: WebhookTypeSchema.optional(),
    webhookUrl: HttpUrlSchema.optional(),
  })
  .optional();

export function createSettingsRouter(
  repo: DealRepository,
  config: AppConfig,
  coordinator: SyncCoordinator,
): Router {
  const router = Router();

  router.get('/settings', async (_req, res) => {
    const [settings, lastBatch] = await Promise.all([
      repo.getSettings(),
      repo.getMetaValue<{ lastBatchAt: string | null; lastBatchCount: number; lastError: string | null }>(
        'ai_last_batch',
        { lastBatchAt: null, lastBatchCount: 0, lastError: null },
      ),
    ]);
    res.json({
      settings,
      aiStatus: {
        ...getPublicAiStatus(config),
        ...lastBatch,
      },
    });
  });

  router.patch('/settings', async (req, res) => {
    const parsed = AppSettingsPatchSchema.safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }
    const settings = await repo.updateSettings(parsed.data);
    coordinator.refreshSchedule();
    res.json({ settings });
  });

  router.post('/alerts/test', async (req, res) => {
    const parsed = TestAlertBodySchema.safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }
    const result = await sendTestAlert(repo, parsed.data ?? {}, config);
    res.status(result.ok ? 200 : 400).json(result);
  });

  router.get('/backup/export', async (req, res) => {
    const payload = await repo.exportBackup();
    if (req.query.download === '1') {
      res.setHeader('Content-Disposition', 'attachment; filename="dropscout-backup.json"');
    }
    res.json(payload);
  });

  router.post('/backup/import', async (req, res) => {
    const parsed = BackupPayloadSchema.safeParse(req.body);
    if (!parsed.success) {
      sendValidationError(res, parsed.error);
      return;
    }
    const restored = await repo.importBackup(parsed.data);
    res.json({ ok: true, restored });
  });

  return router;
}
