import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { describe, expect, it, vi } from 'vitest';
import type { D1DatabaseLike, D1PreparedStatementLike, D1ResultLike } from '../server/db/d1Types.js';
import { D1DealRepository } from '../server/db/d1Repository.js';
import { evaluateRawItem } from '../server/engine/rulesEngine.js';
import {
  cleanMerchantUrl,
  extractDirectLink,
  isKnownRedirectorUrl,
  unwrapRedirectUrl,
} from '../server/ingest/directLinkExtractor.js';
import { parseFeedXml } from '../server/ingest/feedXml.js';
import {
  parseCheapSharkPayload,
  parseGamerPowerPayload,
  parseSteamSpecialsPayload,
} from '../server/ingest/jsonAdapters.js';
import {
  resolveDealLink,
  resolveRedirectChain,
  validateResolvableUrl,
} from '../server/ingest/linkResolver.js';
import { handleApiRequest, type WorkerEnv } from '../worker/index.js';

function createD1Shim(): { db: D1DatabaseLike; close: () => void } {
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
      return (sqlite.prepare(sql).get(...args) as T | undefined) ?? null;
    },
    async all<T = unknown>(): Promise<D1ResultLike<T>> {
      return { results: sqlite.prepare(sql).all(...args) as T[], success: true };
    },
    async run<T = unknown>(): Promise<D1ResultLike<T>> {
      const info = sqlite.prepare(sql).run(...args);
      return { results: [], success: true, meta: { changes: info.changes } };
    },
  });

  return {
    db: {
      prepare: (q) => makeStmt(q),
      async batch<T = unknown>(stmts: D1PreparedStatementLike[]) {
        const out: D1ResultLike<T>[] = [];
        for (const s of stmts) out.push(await s.run<T>());
        return out;
      },
    },
    close: () => sqlite.close(),
  };
}

describe('directLinkExtractor — Tier 1 & Tier 2 extraction', () => {
  it('1. extracts outbound retailer link from raw HTML before sanitization and ignores noise/self/social/image links', () => {
    const rawHtml = `
      <p><img src="https://cdn.example.com/photo.jpg" /></p>
      <a href="https://www.dealnews.com/comments/123#comments">Comments</a>
      <a href="https://x.com/dealnews/status/999">Tweet</a>
      <a href="https://www.dealnews.com/2026/12/20/other-roundup/">Yesterday's post</a>
      <a href="https://www.amazon.com/dp/B0ANKER65W?tag=dealnews-20&amp;utm_source=rss">Buy at Amazon</a>
      <a href="https://www.dealnews.com/login">Login</a>
      <a href="https://cdn.example.com/banner.webp">Image</a>
    `;

    const result = extractDirectLink({
      rawHtml,
      itemLink: 'https://www.dealnews.com/Anker-65W-Charger/12345.html',
      merchant: 'Amazon',
    });
    expect(result.linkStatus).toBe('DIRECT');
    expect(result.directUrl).toBe('https://www.amazon.com/dp/B0ANKER65W');

    // End-to-end through parseFeedXml + evaluateRawItem
    const rss = `<?xml version="1.0"?><rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel><item><title>Anker 65W Charger $19.99</title><link>https://www.dealnews.com/Anker-65W/123.html</link><description><![CDATA[${rawHtml}]]></description></item></channel></rss>`;
    const parsed = parseFeedXml(rss, 5);
    const deal = evaluateRawItem({
      feedId: 'feed-dealnews',
      feedName: 'DealNews',
      rawTitle: parsed[0].title,
      rawSummary: parsed[0].summary,
      rawHtml: parsed[0].rawHtml,
      rawUrl: parsed[0].link,
    })!;
    expect(deal.linkStatus).toBe('DIRECT');
    expect(deal.directUrl).toBe('https://www.amazon.com/dp/B0ANKER65W');
    expect(deal.sourceUrl).toBe('https://www.dealnews.com/Anker-65W/123.html');
    expect(deal.canonicalUrl).toBe('https://dealnews.com/Anker-65W/123.html');
  });

  it('2. unwraps nested URL-encoded query parameters up to 3 levels with zero HTTP requests', () => {
    const singleHop =
      'https://slickdeals.net/?u2=https%3A%2F%2Fwww.walmart.com%2Fip%2F12345%3Ftag%3Dabc';
    const unwrapped = unwrapRedirectUrl(singleHop, 3);
    expect(unwrapped).toBe('https://www.walmart.com/ip/12345?tag=abc');
    expect(cleanMerchantUrl(unwrapped)).toBe('https://www.walmart.com/ip/12345');

    const extracted = extractDirectLink({
      rawHtml: `<a href="${singleHop}">View Deal</a>`,
      itemLink: 'https://slickdeals.net/f/9999',
      merchant: 'Walmart',
    });
    expect(extracted.linkStatus).toBe('DIRECT');
    expect(extracted.directUrl).toBe('https://www.walmart.com/ip/12345');

    const nested =
      'https://slickdeals.net/out/?redirect=' +
      encodeURIComponent(
        'https://go.skimresources.com/?url=' +
          encodeURIComponent('https://www.bestbuy.com/site/sku/123?sku=654321&utm_campaign=x'),
      );
    expect(cleanMerchantUrl(unwrapRedirectUrl(nested, 3))).toBe(
      'https://www.bestbuy.com/site/sku/123?sku=654321',
    );
  });

  it('3. strips affiliate/tracking parameters while preserving product-ID params (asin, sku, id, dealID)', () => {
    const dirty =
      'https://www.example.com/product?id=42&asin=B0XYZ&sku=9988&dealID=abc%3D&utm_source=rss&utm_medium=feed&tag=aff-20&aff_id=5&subid1=foo&irclickid=bar&cjevent=baz&campid=1&ranMID=2&ranEAID=3&ranSiteID=4&source=rss&sc_src=email&mc_cid=9&fbclid=xyz&gclid=123';
    const cleaned = cleanMerchantUrl(dirty)!;
    const parsed = new URL(cleaned);
    expect(parsed.searchParams.get('id')).toBe('42');
    expect(parsed.searchParams.get('asin')).toBe('B0XYZ');
    expect(parsed.searchParams.get('sku')).toBe('9988');
    expect(parsed.searchParams.get('dealID')).toBe('abc=');
    for (const bad of [
      'utm_source',
      'utm_medium',
      'tag',
      'aff_id',
      'subid1',
      'irclickid',
      'cjevent',
      'campid',
      'ranMID',
      'ranEAID',
      'ranSiteID',
      'source',
      'sc_src',
      'mc_cid',
      'fbclid',
      'gclid',
    ]) {
      expect(parsed.searchParams.has(bad)).toBe(false);
    }
  });

  it('4. recognizes shorteners and affiliate redirectors as REDIRECT_PENDING', () => {
    const redirectors = [
      'https://amzn.to/3AbCdEf',
      'https://howl.me/cl123456',
      'https://slickdeals.net/click?lno=1&u3=opaqueToken',
      'https://bestbuycreators.7tiv.net/LKJaJZ',
      'https://www.gamerpower.com/open/demonic-mahjong',
      'https://click.linksynergy.com/deeplink?id=xyz',
    ];
    for (const url of redirectors) {
      expect(isKnownRedirectorUrl(url)).toBe(true);
    }

    const res = extractDirectLink({
      rawHtml: '<a href="https://amzn.to/3AbCdEf">Buy Now</a>',
      itemLink: 'https://9to5toys.com/2026/12/21/charger-deal/',
      merchant: 'Amazon',
    });
    expect(res.linkStatus).toBe('REDIRECT_PENDING');
    expect(res.directUrl).toBe('https://amzn.to/3AbCdEf');
  });
});

describe('validateResolvableUrl — SSRF guard', () => {
  it('5. blocks private/loopback/CGNAT IPv4, IPv6, credentials, and non-http schemes', () => {
    const blocked = [
      'http://127.0.0.1/admin',
      'http://10.0.0.1/secret',
      'http://172.16.0.1/internal',
      'http://172.31.255.255/',
      'http://192.168.1.1/',
      'http://169.254.169.254/latest/meta-data/',
      'http://100.64.0.1/',
      'http://0.0.0.0/',
      'http://[::1]/',
      'http://[fc00::1]/',
      'http://[fd12:3456::1]/',
      'http://[fe80::1]/',
      'http://localhost:3001/api/health',
      'http://router.local/',
      'https://user:pass@example.com/deal',
      'javascript:alert(1)',
      'data:text/html,<h1>hi</h1>',
      'file:///etc/passwd',
    ];
    for (const u of blocked) {
      expect(validateResolvableUrl(u).ok, `expected blocked: ${u}`).toBe(false);
    }
    expect(validateResolvableUrl('https://www.amazon.com/dp/B0ANKER65').ok).toBe(true);
  });
});

describe('API adapter direct link shortcuts & Tier 3 lazy resolver', () => {
  it('6. builds Steam direct URLs, GamerPower /open/ REDIRECT_PENDING, and keeps CheapShark redirect passthrough untouched', async () => {
    const steam = parseSteamSpecialsPayload(
      {
        specials: {
          items: [
            { id: 1091500, type: 0, name: 'Cyberpunk 2077', discounted: true, discount_percent: 65, original_price: 5999, final_price: 2099 },
          ],
        },
      },
      { feedId: 'feed-steam-specials', feedName: 'Steam Specials' },
    );
    expect(steam[0].forcedDirectUrl).toBe('https://store.steampowered.com/app/1091500/');
    expect(steam[0].forcedLinkStatus).toBe('DIRECT');

    const gp = parseGamerPowerPayload(
      [
        {
          id: 3902,
          title: 'Demonic Mahjong (Epic Games) Giveaway',
          worth: '$16.99',
          type: 'Game',
          status: 'Active',
          platforms: 'PC, Epic Games Store',
          gamerpower_url: 'https://www.gamerpower.com/demonic-mahjong-epic-games-giveaway',
          open_giveaway_url: 'https://www.gamerpower.com/open/demonic-mahjong-epic-games-giveaway',
        },
      ],
      { feedId: 'feed-gamerpower', feedName: 'GamerPower Giveaways' },
    );
    expect(gp[0].forcedSourceUrl).toBe('https://www.gamerpower.com/demonic-mahjong-epic-games-giveaway');
    expect(gp[0].forcedDirectUrl).toBe('https://www.gamerpower.com/open/demonic-mahjong-epic-games-giveaway');
    expect(gp[0].forcedLinkStatus).toBe('REDIRECT_PENDING');

    const cs = parseCheapSharkPayload(
      [
        {
          title: 'Hades',
          dealID: 'hades1234',
          storeID: '1',
          salePrice: '6.24',
          normalPrice: '24.99',
          isOnSale: '1',
          savings: '75.0',
          steamRatingCount: '240000',
          metacriticScore: '93',
        },
      ],
      { feedId: 'feed-cheapshark', feedName: 'CheapShark PC Deals' },
    );
    expect(cs[0].forcedLinkStatus).toBe('DIRECT');
    expect(cs[0].forcedDirectUrl).toBe('https://www.cheapshark.com/redirect?dealID=hades1234');

    const fetchSpy = vi.fn();
    const csResolved = await resolveRedirectChain(cs[0].forcedDirectUrl!, { fetchFn: fetchSpy as unknown as typeof fetch });
    expect(csResolved.ok).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('7. resolves redirects via POST /api/deals/:id/resolve, caches DIRECT in D1, and falls back gracefully on 403/timeout with 24h cooldown', async () => {
    const shim = createD1Shim();
    const env: WorkerEnv = {
      DB: shim.db,
      ASSETS: { fetch: vi.fn(async () => new Response('SPA')) },
    };
    try {
      const repo = new D1DealRepository(shim.db);
      const nowIso = new Date().toISOString();
      await repo.upsertDeal({
        id: 'deal-pending-ok',
        dedupeKey: 'test:pending-ok',
        canonicalUrl: 'https://www.gamerpower.com/demonic-mahjong',
        directUrl: 'https://www.gamerpower.com/open/demonic-mahjong',
        sourceUrl: 'https://www.gamerpower.com/demonic-mahjong',
        linkStatus: 'REDIRECT_PENDING',
        linkResolvedAt: null,
        merchant: 'Epic Games Store',
        cleanTitle: 'Demonic Mahjong',
        rawTitle: 'Demonic Mahjong',
        sanitizedSummary: '',
        lane: 'FREEBIE',
        subCategory: 'DIGITAL',
        salePrice: 0,
        origPrice: 16.99,
        discountPct: 100,
        valueLabel: '$0.00',
        promoCode: null,
        promoCodeConfidence: 'NONE',
        trapFlags: [],
        hasHardTrap: false,
        ruleScore: 8.5,
        finalScore: 8.5,
        seenCount: 1,
        heatScore: 9.0,
        firstSeenAt: nowIso,
        lastSeenAt: nowIso,
        expiresAt: null,
        isExpired: false,
      });

      const okFetch = vi.fn(async () =>
        new Response(null, {
          status: 301,
          headers: { location: 'https://store.epicgames.com/p/demonic-mahjong?utm_source=gamerpower' },
        }),
      );
      const res = await handleApiRequest(
        new Request('https://dropscout.workers.dev/api/deals/deal-pending-ok/resolve', { method: 'POST' }),
        env,
        okFetch as unknown as typeof fetch,
      );
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.resolved).toBe(true);
      expect(body.deal.linkStatus).toBe('DIRECT');
      expect(body.deal.directUrl).toBe('https://store.epicgames.com/p/demonic-mahjong');

      // Second call uses cached DIRECT result without fetching
      const cachedRes = await resolveDealLink(repo, 'deal-pending-ok', { fetchFn: okFetch as unknown as typeof fetch });
      expect(cachedRes?.cached).toBe(true);
      expect(okFetch).toHaveBeenCalledTimes(1);

      // 403 / blocked host -> RESOLVE_FAILED + sourceUrl fallback + 24h cooldown
      await repo.upsertDeal({
        id: 'deal-pending-403',
        dedupeKey: 'test:pending-403',
        canonicalUrl: 'https://slickdeals.net/f/blocked-deal',
        directUrl: 'https://slickdeals.net/click?u3=opaque',
        sourceUrl: 'https://slickdeals.net/f/blocked-deal',
        linkStatus: 'REDIRECT_PENDING',
        linkResolvedAt: null,
        merchant: 'Best Buy',
        cleanTitle: 'Blocked Redirect Deal',
        rawTitle: 'Blocked Redirect Deal',
        sanitizedSummary: '',
        lane: 'COUPON',
        subCategory: 'GEAR_TECH',
        salePrice: 99,
        origPrice: 199,
        discountPct: 50,
        valueLabel: '$99',
        promoCode: null,
        promoCodeConfidence: 'NONE',
        trapFlags: [],
        hasHardTrap: false,
        ruleScore: 7.5,
        finalScore: 7.5,
        seenCount: 1,
        heatScore: 8.0,
        firstSeenAt: nowIso,
        lastSeenAt: nowIso,
        expiresAt: null,
        isExpired: false,
      });

      const failFetch = vi.fn(async () =>
        new Response('Just a moment...', { status: 403, headers: { 'cf-mitigated': 'challenge' } }),
      );
      const failRes = await handleApiRequest(
        new Request('https://dropscout.workers.dev/api/deals/deal-pending-403/resolve', { method: 'POST' }),
        env,
        failFetch as unknown as typeof fetch,
      );
      const failBody = await failRes.json();
      expect(failBody.resolved).toBe(false);
      expect(failBody.deal.linkStatus).toBe('RESOLVE_FAILED');
      expect(failBody.deal.directUrl).toBeNull();
      expect(failBody.fallbackUrl).toBe('https://slickdeals.net/f/blocked-deal');

      // Cooldown prevents retrying within 24h
      const retryRes = await resolveDealLink(repo, 'deal-pending-403', { fetchFn: failFetch as unknown as typeof fetch });
      expect(retryRes?.cached).toBe(true);
      expect(failFetch).toHaveBeenCalledTimes(1);
    } finally {
      shim.close();
    }
  });

  it('keeps migrations/0004_direct_links.sql free of -- comments and smart quotes for Cloudflare D1 Console', () => {
    const sql = fs.readFileSync(path.resolve(process.cwd(), 'migrations', '0004_direct_links.sql'), 'utf8');
    expect(sql).not.toMatch(/--/);
    expect(sql).not.toMatch(/[\u2018\u2019\u201C\u201D]/);
    expect(sql).toContain('ALTER TABLE deals ADD COLUMN direct_url TEXT;');
    expect(sql).toContain('UPDATE deals SET source_url = canonical_url WHERE source_url IS NULL;');
  });
});
