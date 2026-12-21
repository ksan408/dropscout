import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express, { type NextFunction, type Request, type Response } from 'express';
import { getPublicAiStatus, loadConfig, type AppConfig } from './config.js';
import { SqliteDealRepository, type DealRepository } from './db/repository.js';
import { STARTER_FEEDS } from './ingest/defaultFeeds.js';
import { SyncCoordinator } from './ingest/poller.js';
import { createDealsRouter } from './routes/deals.js';
import { createFeedsRouter } from './routes/feeds.js';
import { createSettingsRouter } from './routes/settings.js';
import { createSyncRouter } from './routes/sync.js';
import { createTrialsRouter } from './routes/trials.js';
import { createWatchRouter } from './routes/watch.js';

export function createApp(
  repo: DealRepository,
  config: AppConfig = loadConfig(),
  coordinator: SyncCoordinator = new SyncCoordinator(repo, config),
) {
  const app = express();
  app.use(express.json({ limit: '4mb' }));

  app.get('/api/health', async (_req, res) => {
    const [counts, feeds] = await Promise.all([repo.getCountsByLane(true), repo.listFeeds()]);
    res.json({
      ok: true,
      dbReady: true,
      dealCount: counts.ALL,
      activeFeeds: feeds.filter((f) => f.enabled).length,
      aiStatus: getPublicAiStatus(config),
    });
  });

  app.use('/api/deals', createDealsRouter(repo));
  app.use('/api/feeds', createFeedsRouter(repo));
  app.use('/api/trials', createTrialsRouter(repo));
  app.use('/api/watch', createWatchRouter(repo));
  app.use('/api', createSyncRouter(repo, coordinator));
  app.use('/api', createSettingsRouter(repo, config, coordinator));

  // Unmatched API route -> clean JSON 404
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });

  const distDir = path.resolve(process.cwd(), 'dist');
  if (fs.existsSync(distDir)) {
    app.use(express.static(distDir));
    // Express 5-safe SPA fallback (never use app.get('*', ...))
    app.use((req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api')) {
        next();
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  // Central Express 5 error handler
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof SyntaxError && 'body' in err) {
      res.status(400).json({ error: 'Invalid JSON request body' });
      return;
    }
    const code = (err as { code?: string })?.code;
    if (code === 'SQLITE_CONSTRAINT_UNIQUE' || code === 'SQLITE_CONSTRAINT_PRIMARYKEY') {
      res.status(409).json({ error: 'Resource already exists' });
      return;
    }
    console.error('[DropScout API Error]', err);
    res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}

async function ensureStarterFeeds(repo: DealRepository): Promise<void> {
  const feeds = await repo.listFeeds();
  if (feeds.length > 0) return;
  for (const feed of STARTER_FEEDS) {
    await repo.upsertFeed(feed);
  }
}

const isDirectEntry =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectEntry) {
  const config = loadConfig();
  const repo = new SqliteDealRepository(config.dbPath);
  const coordinator = new SyncCoordinator(repo, config);
  void ensureStarterFeeds(repo).then(() => {
    const app = createApp(repo, config, coordinator);
    coordinator.startScheduler();
    const server = app.listen(config.port, config.host, () => {
      console.log(`DropScout API listening on http://${config.host}:${config.port}`);
    });
    const shutdown = () => {
      coordinator.stopScheduler();
      server.close(() => {
        void repo.close().finally(() => process.exit(0));
      });
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
  });
}
