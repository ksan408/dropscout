import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { D1DatabaseLike, D1PreparedStatementLike, D1ResultLike } from '../server/db/d1Types.js';
import { D1DealRepository } from '../server/db/d1Repository.js';
import { parseFeedXml } from '../server/ingest/feedXml.js';
import { isValidDealsSnapshot } from '../src/hooks/useDeals.js';
import { fetchDeals } from '../src/lib/api.js';
import { cacheGet } from '../src/lib/storage.js';
import worker, { handleApiRequest, type WorkerEnv } from '../worker/index.js';
import { runScheduledSync } from '../worker/sync.js';

function createSqliteD1Shim(): { db: D1DatabaseLike; close: () => void } {
  const sqlite = new Database(':memory:');
  const migDir = path.resolve(process.cwd(), 'migrations');
  for (const file of fs.readdirSync(migDir).filter((f) => f.endsWith('.sql')).sort()) {
    sqlite.exec(fs.readFileSync(path.join(migDir, file), 'utf8'));
  }

  const makeStmt = (sql: string, args: unknown[] = []): D1PreparedStatementLike => ({
    bind(...values: unknown[]) {
      return makeStmt(sql, values);
    },
    async first<T = unknown>() {
      const row = sqlite.prepare(sql).get(...args) as T | undefined;
      return row ?? null;
    },
    async all<T = unknown>(): Promise<D1ResultLike<T>> {
      const results = sqlite.prepare(sql).all(...args) as T[];
      return { results, success: true };
    },
    async run<T = unknown>(): Promise<D1ResultLike<T>> {
      const info = sqlite.prepare(sql).run(...args);
      return { results: [], success: true, meta: { changes: info.changes } };
    },
  });

  const db: D1DatabaseLike = {
    prepare(query: string) {
      return makeStmt(query);
    },
    async batch<T = unknown>(statements: D1PreparedStatementLike[]): Promise<D1ResultLike<T>[]> {
      const results: D1ResultLike<T>[] = [];
      for (const stmt of statements) {
        results.push(await stmt.run<T>());
      }
      return results;
    },
  };

  return { db, close: () => sqlite.close() };
}

function collectStaticImports(entryFile: string, visited = new Set<string>()): string[] {
  const resolved = path.resolve(entryFile);
  if (visited.has(resolved)) return [];
  visited.add(resolved);
  const src = fs.readFileSync(resolved, 'utf8');
  const found: string[] = [];
  // Ignore type-only imports since TypeScript/Wrangler erase them completely
  const importRe = /^(?!import\s+type\b)(?:import|export)\s+(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/gm;
  let match: RegExpExecArray | null;
  while ((match = importRe.exec(src)) !== null) {
    const spec = match[1];
    found.push(spec);
    if (spec.startsWith('.')) {
      const base = path.resolve(path.dirname(resolved), spec.replace(/\.js$/, '.ts'));
      if (fs.existsSync(base)) {
        found.push(...collectStaticImports(base, visited));
      }
    }
  }
  return found;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Client HTML / null-cache guards', () => {
  it('rejects clearly when /api/deals returns 200 OK HTML instead of JSON', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response('<!doctype html><html><body>SPA</body></html>', {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        }),
      ),
    );
    await expect(fetchDeals()).rejects.toThrow(/Expected JSON/i);
  });

  it('rejects when /api/deals returns JSON null', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response('null', {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );
    await expect(fetchDeals()).rejects.toThrow(/Invalid JSON/i);
  });

  it('returns fallback safely when cache contains null, malformed JSON, or invalid snapshot', async () => {
    const store = new Map<string, string>([
      ['dropscout:deals:ALL', 'null'],
      ['dropscout:deals:FREEBIE', '{bad-json'],
    ]);
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    });

    expect(await cacheGet('deals:ALL', null)).toBeNull();
    expect(await cacheGet('deals:FREEBIE', null)).toBeNull();
    expect(isValidDealsSnapshot(null)).toBe(false);
    expect(isValidDealsSnapshot({})).toBe(false);
    expect(isValidDealsSnapshot({ deals: null })).toBe(false);
    expect(isValidDealsSnapshot({ deals: [] })).toBe(true);
  });
});

describe('Lightweight RSS/Atom XML parser', () => {
  it('parses RSS 2.0 and Atom entries with CDATA and alternate links', () => {
    const rss = `<?xml version="1.0"?><rss version="2.0"><channel><item><title><![CDATA[Free Game on Steam]]></title><link>https://store.steampowered.com/app/123</link><description><![CDATA[100% off today]]></description><pubDate>Sun, 20 Dec 2026 18:00:00 GMT</pubDate></item></channel></rss>`;
    const rssItems = parseFeedXml(rss, 10);
    expect(rssItems).toHaveLength(1);
    expect(rssItems[0].title).toBe('Free Game on Steam');
    expect(rssItems[0].link).toBe('https://store.steampowered.com/app/123');

    const atom = `<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Chipotle BOGO</title><link rel="self" href="https://example.com/self"/><link rel="alternate" href="https://chipotle.example.com/bogo"/><summary>Use code BOGO2026</summary><updated>2026-12-20T18:00:00Z</updated></entry></feed>`;
    const atomItems = parseFeedXml(atom, 10);
    expect(atomItems).toHaveLength(1);
    expect(atomItems[0].link).toBe('https://chipotle.example.com/bogo');
  });
});

describe('Cloudflare Worker + D1DealRepository + Cron isolation', () => {
  it('never statically imports Node built-ins, express, better-sqlite3, dotenv, or rss-parser', () => {
    const specs = collectStaticImports(path.resolve(process.cwd(), 'worker', 'index.ts'));
    const forbidden = specs.filter(
      (s) => s.startsWith('node:') || ['express', 'better-sqlite3', 'dotenv', 'rss-parser'].includes(s),
    );
    expect(forbidden).toEqual([]);
  });

  it('handles full /api/* lifecycle on D1 shim and falls through non-API paths to ASSETS', async () => {
    const shim = createSqliteD1Shim();
    const assetsFetch = vi.fn(async () => new Response('<html>SPA</html>', { status: 200 }));
    const env: WorkerEnv = { DB: shim.db, ASSETS: { fetch: assetsFetch } };
    try {
      const spa = await worker.fetch(new Request('https://dropscout.workers.dev/freebies'), env);
      expect(await spa.text()).toBe('<html>SPA</html>');
      expect(assetsFetch).toHaveBeenCalledTimes(1);

      const seedRes = await handleApiRequest(
        new Request('https://dropscout.workers.dev/api/seed', { method: 'POST', body: '{}' }),
        env,
      );
      expect(seedRes.status).toBe(200);
      expect(seedRes.headers.get('content-type')).toContain('application/json');

      const health = await (await handleApiRequest(new Request('https://dropscout.workers.dev/api/health'), env)).json();
      expect(health.dealCount).toBe(20);

      const deals = await (await handleApiRequest(new Request('https://dropscout.workers.dev/api/deals?lane=FREEBIE'), env)).json();
      expect(deals.deals.length).toBe(5);

      const badFeed = await handleApiRequest(
        new Request('https://dropscout.workers.dev/api/feeds', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'Local', url: 'http://127.0.0.1/rss' }),
        }),
        env,
      );
      expect(badFeed.status).toBe(400);

      const backup = await (await handleApiRequest(new Request('https://dropscout.workers.dev/api/backup/export'), env)).json();
      expect(backup.settings.webhookUrl).toBeUndefined();

      const before = await (await handleApiRequest(new Request('https://dropscout.workers.dev/api/deals/deal-coupon-anker'), env)).json();
      await handleApiRequest(
        new Request('https://dropscout.workers.dev/api/watch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ keyword: 'Anker', mode: 'BOOST', notify: false, minScore: 7 }),
        }),
        env,
      );
      const after = await (await handleApiRequest(new Request('https://dropscout.workers.dev/api/deals/deal-coupon-anker'), env)).json();
      expect(after.deal.finalScore).toBeGreaterThan(before.deal.finalScore);

      // Cron scheduled sync ingests a lightweight mocked RSS feed into D1
      const repo = new D1DealRepository(shim.db);
      const mockFeedFetch = vi.fn(async (input: string | URL | Request) => {
        const u = String(input);
        if (u.includes('gamerpower.com')) {
          return new Response(
            JSON.stringify([
              { id: 101, title: 'Indie Strategy (Steam) Giveaway', worth: '$14.99', type: 'Game', status: 'Active', platforms: 'PC, Steam', open_giveaway_url: 'https://www.gamerpower.com/open/indie-101' },
            ]),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (u.includes('cheapshark.com')) {
          return new Response(
            JSON.stringify([
              { title: 'Celeste', dealID: 'celeste-1', storeID: '1', salePrice: '4.99', normalPrice: '19.99', isOnSale: '1', savings: '75.0', steamRatingCount: '80000', metacriticScore: '88' },
            ]),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (u.includes('store.steampowered.com/api/featuredcategories')) {
          return new Response(
            JSON.stringify({
              specials: {
                items: [
                  { id: 1091500, type: 0, name: 'Cyberpunk 2077', discounted: true, discount_percent: 65, original_price: 5999, final_price: 2099 },
                ],
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        if (u.includes('epicgames.com/freeGamesPromotions')) {
          return new Response(
            JSON.stringify({
              data: {
                Catalog: {
                  searchStore: {
                    elements: [
                      {
                        title: 'PlateUp!',
                        offerType: 'BASE_GAME',
                        productSlug: 'plateup-123/home',
                        catalogNs: { mappings: [{ pageType: 'productHome', pageSlug: 'plateup' }] },
                        price: { totalPrice: { originalPrice: 1999, discountPrice: 0 } },
                        promotions: {
                          promotionalOffers: [
                            {
                              promotionalOffers: [
                                {
                                  startDate: new Date(Date.now() - 3600_000).toISOString(),
                                  endDate: new Date(Date.now() + 86400_000).toISOString(),
                                  discountSetting: { discountPercentage: 0 },
                                },
                              ],
                            },
                          ],
                        },
                      },
                    ],
                  },
                },
              },
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } },
          );
        }
        return new Response(
          `<?xml version="1.0"?><rss version="2.0"><channel><item><title>Steam: Free Indie Puzzle Game 100% Off</title><link>https://store.steampowered.com/app/55555</link><description>Free to keep today</description><pubDate>${new Date().toUTCString()}</pubDate></item></channel></rss>`,
          { status: 200, headers: { 'Content-Type': 'application/rss+xml' } },
        );
      });
      const summary = await runScheduledSync(repo, env, mockFeedFetch as unknown as typeof fetch);
      expect(summary.feedsChecked).toBe(2);
      expect(summary.added).toBeGreaterThanOrEqual(1);
    } finally {
      shim.close();
    }
  });

  it('validates POST /api/ingest/cheapshark payloads, filters shovelware, rejects bad dealIDs, and updates feed health', async () => {
    const shim = createSqliteD1Shim();
    const env: WorkerEnv = {
      DB: shim.db,
      ASSETS: { fetch: vi.fn(async () => new Response('SPA')) },
    };
    try {
      await handleApiRequest(new Request('https://dropscout.workers.dev/api/health'), env);

      // Mark cheapshark feed as previously errored with 403
      const repo = new D1DealRepository(shim.db);
      await repo.updateFeed('feed-cheapshark', {
        status: 'ERROR',
        lastError: 'HTTP 403 Forbidden',
        consecutiveFailures: 2,
      });

      // 1. Valid deal + shovelware deal in same payload -> only valid accepted, feed recovers to OK
      const okRes = await handleApiRequest(
        new Request('https://dropscout.workers.dev/api/ingest/cheapshark', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            feedId: 'feed-cheapshark',
            deals: [
              {
                title: 'Hades',
                dealID: 'OLvl44w7DwFouwpDFiVL9Ge7K2Lsqak%2FMEGjpj7mU%2FQ%3D',
                storeID: '1',
                salePrice: '6.24',
                normalPrice: '24.99',
                savings: '75.03',
                isOnSale: '1',
                steamRatingCount: '240000',
                metacriticScore: '93',
                steamRatingPercent: '98',
                steamRatingText: 'Overwhelmingly Positive',
              },
              {
                title: 'Asset Flip Garbage',
                dealID: 'flip9999',
                storeID: '1',
                salePrice: '0.49',
                normalPrice: '9.99',
                savings: '95.0',
                isOnSale: '1',
                steamRatingCount: '8',
                metacriticScore: '0',
              },
            ],
          }),
        }),
        env,
      );
      expect(okRes.status).toBe(200);
      const okBody = await okRes.json();
      expect(okBody.ok).toBe(true);
      expect(okBody.parsed).toBe(1);
      expect(okBody.added).toBe(1);

      const csFeed = await repo.getFeedById('feed-cheapshark');
      expect(csFeed?.status).toBe('OK');
      expect(csFeed?.lastError).toBeNull();
      expect(csFeed?.lastItemCount).toBe(1);

      // 2. Invalid/malformed dealID rejected with 400
      const badRes = await handleApiRequest(
        new Request('https://dropscout.workers.dev/api/ingest/cheapshark', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            deals: [
              {
                title: 'Bad Deal',
                dealID: '../../evil?redirect=https://evil.example',
                storeID: '1',
                salePrice: '1.00',
                normalPrice: '10.00',
                savings: '90',
                steamRatingCount: '500',
              },
            ],
          }),
        }),
        env,
      );
      expect(badRes.status).toBe(400);
    } finally {
      shim.close();
    }
  });

  it('keeps migrations/0003_quality_v2.sql free of -- comments and smart quotes for Cloudflare D1 Console', () => {
    const sql = fs.readFileSync(path.resolve(process.cwd(), 'migrations', '0003_quality_v2.sql'), 'utf8');
    expect(sql).not.toMatch(/--/);
    expect(sql).not.toMatch(/[\u2018\u2019\u201C\u201D]/);
    expect(sql).toContain('ALTER TABLE deals ADD COLUMN community_score INTEGER;');
  });
});
