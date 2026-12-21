import fs from 'node:fs';
import type { Server } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AppConfig } from '../server/config.js';
import { SqliteDealRepository } from '../server/db/repository.js';
import { seedDatabase } from '../server/db/seed.js';
import { createApp } from '../server/index.js';
import { SyncCoordinator } from '../server/ingest/poller.js';

let tempDir: string;
let repo: SqliteDealRepository;
let server: Server;
let baseUrl: string;

beforeAll(async () => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dropscout-api-'));
  const dbPath = path.join(tempDir, 'api.db');
  repo = new SqliteDealRepository(dbPath);
  await seedDatabase(repo);
  const config: AppConfig = {
    port: 0,
    host: '127.0.0.1',
    dataDir: tempDir,
    dbPath,
    aiProvider: 'OFF',
    ollamaBaseUrl: 'http://localhost:11434',
    ollamaModel: 'llama3.2',
    geminiApiKey: '',
    geminiModel: 'gemini-2.5-flash',
    defaultNtfyUrl: '',
    defaultDiscordUrl: '',
  };
  const coordinator = new SyncCoordinator(repo, config);
  const app = createApp(repo, config, coordinator);
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address() as { port: number };
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await repo.close();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe('Express 5 REST API integration', () => {
  it('serves /api/health and filtered /api/deals with Save/Hide persistence', async () => {
    const health = await (await fetch(`${baseUrl}/api/health`)).json();
    expect(health.ok).toBe(true);
    expect(health.dealCount).toBe(20);
    expect(health.aiStatus.provider).toBe('OFF');

    const freebies = await (await fetch(`${baseUrl}/api/deals?lane=FREEBIE&hideTraps=EXPIRED,NEW_LINE_PORTIN,BILL_CREDITS`)).json();
    expect(freebies.deals.length).toBe(5); // excludes carrier trap freebie

    const allFreebies = await (await fetch(`${baseUrl}/api/deals?lane=FREEBIE&hideTraps=none&minScore=0`)).json();
    expect(allFreebies.deals.length).toBe(6);

    const patched = await fetch(`${baseUrl}/api/deals/deal-free-steam-indie`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isSaved: true }),
    });
    expect(patched.status).toBe(200);
    expect((await patched.json()).deal.isSaved).toBe(true);
  });

  it('blocks loopback and private LAN IP feed URLs on POST /api/feeds', async () => {
    for (const badUrl of ['http://127.0.0.1:8080/feed.xml', 'http://192.168.1.10/rss', 'http://localhost/feed']) {
      const res = await fetch(`${baseUrl}/api/feeds`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Bad Feed', url: badUrl }),
      });
      expect(res.status).toBe(400);
    }

    const okRes = await fetch(`${baseUrl}/api/feeds`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Custom Public Feed', url: 'https://feeds.example.org/deals.xml', categoryHint: 'ALL', pollIntervalMin: 30 }),
    });
    expect(okRes.status).toBe(201);
    const created = (await okRes.json()).feed;
    const delRes = await fetch(`${baseUrl}/api/feeds/${created.id}`, { method: 'DELETE' });
    expect(delRes.status).toBe(200);
  });

  it('manages trials CRUD and watch-rule score recomputation', async () => {
    const createTrial = await fetch(`${baseUrl}/api/trials`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: 'Test Cloud Trial',
        merchant: 'CloudCo',
        kind: 'TRIAL',
        startedAt: new Date().toISOString(),
        cancelByAt: new Date(Date.now() + 3 * 86_400_000).toISOString(),
        renewalCost: 19.99,
      }),
    });
    expect(createTrial.status).toBe(201);
    const trial = (await createTrial.json()).trial;

    const listTrials = await (await fetch(`${baseUrl}/api/trials`)).json();
    expect(listTrials.expiringSoonCount).toBeGreaterThanOrEqual(2);

    const cancel = await fetch(`${baseUrl}/api/trials/${trial.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'CANCELLED' }),
    });
    expect((await cancel.json()).trial.status).toBe('CANCELLED');

    const beforeDeal = await (await fetch(`${baseUrl}/api/deals/deal-coupon-anker`)).json();
    const watchRes = await fetch(`${baseUrl}/api/watch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ keyword: 'Anker', mode: 'BOOST', notify: false, minScore: 7 }),
    });
    expect(watchRes.status).toBe(201);
    const afterDeal = await (await fetch(`${baseUrl}/api/deals/deal-coupon-anker`)).json();
    expect(afterDeal.deal.finalScore).toBeGreaterThan(beforeDeal.deal.finalScore);
  });

  it('omits webhookUrl from /api/backup/export and restores cleanly via /api/backup/import', async () => {
    await fetch(`${baseUrl}/api/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ webhookType: 'NTFY', webhookUrl: 'https://ntfy.example.com/secret-topic' }),
    });
    const backup = await (await fetch(`${baseUrl}/api/backup/export`)).json();
    expect(backup.version).toBe(1);
    expect(backup.settings.webhookUrl).toBeUndefined();

    const importRes = await fetch(`${baseUrl}/api/backup/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(backup),
    });
    expect(importRes.status).toBe(200);
    expect((await importRes.json()).ok).toBe(true);
  });
});
