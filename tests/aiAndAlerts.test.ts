import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { dispatchAlertsForDeals, MAX_ALERTS_PER_SYNC } from '../server/alerts/notifier.js';
import type { AppConfig } from '../server/config.js';
import { SqliteDealRepository } from '../server/db/repository.js';
import { seedDatabase } from '../server/db/seed.js';
import { enrichTopDeals, parseAiEnrichmentResponse } from '../server/engine/aiEnricher.js';

const tempDirs: string[] = [];

async function makeTempRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dropscout-ai-'));
  tempDirs.push(dir);
  const dbPath = path.join(dir, 'test.db');
  const repo = new SqliteDealRepository(dbPath);
  await seedDatabase(repo);
  const config: AppConfig = {
    port: 0,
    host: '127.0.0.1',
    dataDir: dir,
    dbPath,
    aiProvider: 'OFF',
    ollamaBaseUrl: 'http://localhost:11434',
    ollamaModel: 'llama3.2',
    geminiApiKey: '',
    geminiModel: 'gemini-2.5-flash',
    defaultNtfyUrl: '',
    defaultDiscordUrl: '',
  };
  return { repo, config };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('aiEnricher & notifier', () => {
  it('parses valid and markdown-fenced AI JSON and rejects malformed payloads gracefully', () => {
    const valid = parseAiEnrichmentResponse(
      '```json\n{"items":[{"id":"deal-1","aiScore":8.5,"aiSummary":"Solid deal.","extraTraps":["YMMV"]}]}\n```',
    );
    expect(valid.ok).toBe(true);
    expect(valid.items[0].aiScore).toBe(8.5);

    const malformed = parseAiEnrichmentResponse('not valid json {');
    expect(malformed.ok).toBe(false);
    expect(malformed.items).toEqual([]);

    const badSchema = parseAiEnrichmentResponse(
      JSON.stringify({ items: [{ id: 'deal-1', aiScore: 15, aiSummary: 'Out of range' }] }),
    );
    expect(badSchema.ok).toBe(false);
  });

  it('stays OFF by default and never overwrites HIGH-confidence promo codes or URLs', async () => {
    const { repo, config } = await makeTempRepo();
    try {
      const mockFetch = vi.fn();
      const offResult = await enrichTopDeals(repo, config, mockFetch as unknown as typeof fetch);
      expect(offResult.skipped).toBe(true);
      expect(mockFetch).not.toHaveBeenCalled();

      const before = await repo.getDealById('deal-bogo-chipotle');
      expect(before?.promoCode).toBe('BOGO2026');
      expect(before?.promoCodeConfidence).toBe('HIGH');

      const ollamaConfig: AppConfig = { ...config, aiProvider: 'OLLAMA' };
      const okFetch = vi.fn(async () =>
        new Response(
          JSON.stringify({
            message: {
              content: JSON.stringify({
                items: [
                  {
                    id: 'deal-bogo-chipotle',
                    aiScore: 9.1,
                    aiSummary: 'Strong dinner value when ordering two entrees.',
                    extraTraps: ['YMMV'],
                  },
                ],
              }),
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );
      const res = await enrichTopDeals(repo, ollamaConfig, okFetch as unknown as typeof fetch);
      expect(res.enriched).toBe(1);

      const after = await repo.getDealById('deal-bogo-chipotle');
      expect(after?.aiScore).toBe(9.1);
      expect(after?.promoCode).toBe('BOGO2026');
      expect(after?.canonicalUrl).toBe(before?.canonicalUrl);
      expect(after?.trapFlags).toContain('YMMV');
    } finally {
      await repo.close();
    }
  });

  it('sends ntfy and Discord alerts, deduplicates repeat deals, and caps per-sync volume', async () => {
    const { repo, config } = await makeTempRepo();
    try {
      await repo.updateSettings({
        webhookType: 'NTFY',
        webhookUrl: 'https://ntfy.example.com/dropscout-test',
        webhookMinScore: 6.0,
        webhookLanes: ['FREEBIE', 'BOGO', 'COUPON', 'TRIAL'],
      });
      const { deals } = await repo.listDeals({ limit: 20, hideTraps: { EXPIRED: true } });
      const sentUrls: string[] = [];
      const mockFetch = vi.fn(async (url: string | URL | Request) => {
        sentUrls.push(String(url));
        return new Response('ok', { status: 200 });
      });

      const first = await dispatchAlertsForDeals(repo, deals, config, mockFetch as unknown as typeof fetch);
      expect(first.sent).toBe(MAX_ALERTS_PER_SYNC);

      // Re-running with the exact same top deals must NOT re-alert those already sent
      const subset = deals.slice(0, MAX_ALERTS_PER_SYNC);
      const second = await dispatchAlertsForDeals(repo, subset, config, mockFetch as unknown as typeof fetch);
      expect(second.sent).toBe(0);

      // Switch to Discord and verify embed payload formatting
      await repo.updateSettings({
        webhookType: 'DISCORD',
        webhookUrl: 'https://discord.example.com/api/webhooks/1/abc',
      });
      let discordBody: unknown = null;
      const discordFetch = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
        discordBody = init?.body ? JSON.parse(String(init.body)) : null;
        return new Response(null, { status: 204 });
      });
      const third = await dispatchAlertsForDeals(
        repo,
        [deals[0]],
        config,
        discordFetch as unknown as typeof fetch,
      );
      expect(third.sent).toBe(1);
      expect((discordBody as { embeds?: unknown[] })?.embeds).toHaveLength(1);
    } finally {
      await repo.close();
    }
  });
});
