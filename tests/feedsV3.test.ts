import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_APP_SETTINGS } from '../shared/types.js';
import type { DealWithSources, FeedConfig } from '../shared/types.js';
import { findDuplicateDeal, mergeDealHit } from '../server/engine/deduper.js';
import { evaluateQualityGate } from '../server/engine/qualityGate.js';
import { evaluateRawItem } from '../server/engine/rulesEngine.js';
import { extractDirectLink } from '../server/ingest/directLinkExtractor.js';
import { parseFeedXml, validateXmlFeedBody } from '../server/ingest/feedXml.js';
import { parseEpicFreeGamesPayload, parseGamerPowerPayload } from '../server/ingest/jsonAdapters.js';
import { testSingleFeed } from '../server/ingest/poller.js';

function toDealWithSources(input: NonNullable<ReturnType<typeof evaluateRawItem>>): DealWithSources {
  const id = input.id ?? 'deal-test';
  return {
    ...input,
    id,
    directUrl: input.directUrl ?? null,
    sourceUrl: input.sourceUrl ?? input.canonicalUrl,
    linkStatus: input.linkStatus ?? 'UNKNOWN',
    communityScore: input.communityScore ?? null,
    aiScore: input.aiScore ?? null,
    aiSummary: input.aiSummary ?? null,
    expiresAt: input.expiresAt ?? null,
    isSaved: false,
    isDismissed: false,
    linkResolvedAt: input.linkResolvedAt ?? null,
    sources: (input.sources ?? []).map((s) => ({ ...s, dealId: id })),
  };
}

describe('Epic Games Store freeGamesPromotions adapter (JSON_EPIC)', () => {
  const nowMs = Date.parse('2026-12-21T18:00:00Z');
  const activeStart = '2026-12-21T16:00:00.000Z';
  const activeEnd = '2026-12-22T16:00:00.000Z';
  const futureStart = '2026-12-22T16:00:00.000Z';
  const futureEnd = '2026-12-23T16:00:00.000Z';

  it('keeps active $0 games with productHome slug + expiresAt, strips /home, and ignores upcoming / F2P items', () => {
    const payload = {
      data: {
        Catalog: {
          searchStore: {
            elements: [
              {
                title: 'PlateUp!',
                offerType: 'BASE_GAME',
                productSlug: 'plateup-fallback/home',
                urlSlug: 'plateup-urlslug',
                catalogNs: {
                  mappings: [
                    { pageType: 'other', pageSlug: 'wrong-slug' },
                    { pageType: 'productHome', pageSlug: 'plateup' },
                  ],
                },
                price: { totalPrice: { originalPrice: 1999, discountPrice: 0 } },
                promotions: {
                  promotionalOffers: [
                    {
                      promotionalOffers: [
                        { startDate: activeStart, endDate: activeEnd, discountSetting: { discountPercentage: 0 } },
                      ],
                    },
                  ],
                },
              },
              {
                title: 'Trailing Home Game',
                offerType: 'BASE_GAME',
                productSlug: 'trailing-home-game/home',
                catalogNs: { mappings: [] },
                price: { totalPrice: { originalPrice: 2499, discountPrice: 0 } },
                promotions: {
                  promotionalOffers: [
                    {
                      promotionalOffers: [
                        { startDate: activeStart, endDate: activeEnd, discountSetting: { discountPercentage: 0 } },
                      ],
                    },
                  ],
                },
              },
              {
                title: 'Mystery Game 7 - Holiday Sale 2026',
                offerType: 'OTHERS',
                productSlug: '[]',
                urlSlug: 'holidaysale-mysterygame7-2026',
                price: { totalPrice: { originalPrice: 0, discountPrice: 0 } },
                promotions: {
                  upcomingPromotionalOffers: [
                    {
                      promotionalOffers: [
                        { startDate: futureStart, endDate: futureEnd, discountSetting: { discountPercentage: 0 } },
                      ],
                    },
                  ],
                },
              },
              {
                title: 'Always Free-to-Play Shooter',
                offerType: 'BASE_GAME',
                productSlug: 'always-f2p',
                price: { totalPrice: { originalPrice: 0, discountPrice: 0 } },
                promotions: {
                  promotionalOffers: [
                    {
                      promotionalOffers: [
                        { startDate: activeStart, endDate: activeEnd, discountSetting: { discountPercentage: 0 } },
                      ],
                    },
                  ],
                },
              },
              {
                title: 'Demonic Mahjong',
                offerType: 'OTHERS',
                productSlug: 'demonic-mahjong-b2778d',
                urlSlug: 'holidaysale-mysterygame6-2026',
                price: { totalPrice: { originalPrice: 0, discountPrice: 0 } },
                promotions: {
                  promotionalOffers: [
                    {
                      promotionalOffers: [
                        { startDate: activeStart, endDate: activeEnd, discountSetting: { discountPercentage: 0 } },
                      ],
                    },
                  ],
                },
              },
            ],
          },
        },
      },
    };

    const items = parseEpicFreeGamesPayload(payload, {
      feedId: 'feed-epic-freebies',
      feedName: 'Epic Games Freebies',
      nowMs,
    });

    expect(items.map((i) => i.rawTitle)).toEqual(['PlateUp!', 'Trailing Home Game', 'Demonic Mahjong']);

    const plateUp = items[0];
    expect(plateUp.forcedLane).toBe('FREEBIE');
    expect(plateUp.forcedSubCategory).toBe('DIGITAL');
    expect(plateUp.forcedSalePrice).toBe(0);
    expect(plateUp.forcedOrigPrice).toBe(19.99);
    expect(plateUp.forcedMerchant).toBe('Epic Games Store');
    expect(plateUp.forcedDirectUrl).toBe('https://store.epicgames.com/en-US/p/plateup');
    expect(plateUp.forcedLinkStatus).toBe('DIRECT');
    expect(plateUp.expiresAt).toBe(activeEnd);

    const trailing = items[1];
    expect(trailing.forcedDirectUrl).toBe('https://store.epicgames.com/en-US/p/trailing-home-game');
  });

  it('merges duplicate Epic Games giveaway with GamerPower into one boosted card', () => {
    const epicItems = parseEpicFreeGamesPayload(
      {
        data: {
          Catalog: {
            searchStore: {
              elements: [
                {
                  title: 'PlateUp!',
                  offerType: 'BASE_GAME',
                  catalogNs: { mappings: [{ pageType: 'productHome', pageSlug: 'plateup' }] },
                  price: { totalPrice: { originalPrice: 1999, discountPrice: 0 } },
                  promotions: {
                    promotionalOffers: [
                      {
                        promotionalOffers: [
                          { startDate: activeStart, endDate: activeEnd, discountSetting: { discountPercentage: 0 } },
                        ],
                      },
                    ],
                  },
                },
              ],
            },
          },
        },
      },
      { feedId: 'feed-epic-freebies', feedName: 'Epic Games Freebies', nowMs },
    );

    const gpItems = parseGamerPowerPayload(
      [
        {
          id: 999,
          title: 'PlateUp! (Epic Games) Giveaway',
          worth: '$19.99',
          type: 'Game',
          status: 'Active',
          platforms: 'PC, Epic Games Store',
          open_giveaway_url: 'https://www.gamerpower.com/open/plateup-epic',
          end_date: '2026-12-22 16:00:00',
        },
      ],
      { feedId: 'feed-gamerpower', feedName: 'GamerPower Giveaways', nowMs },
    );

    const epicDeal = toDealWithSources(evaluateRawItem(epicItems[0])!);
    const gpDeal = evaluateRawItem(gpItems[0])!;

    const dup = findDuplicateDeal(gpDeal, [epicDeal], 48);
    expect(dup).not.toBeNull();
    const merged = mergeDealHit(dup!, gpDeal, [], nowMs);
    expect(merged.seenCount).toBe(2);
    expect(merged.sources).toHaveLength(2);
    expect(merged.directUrl).toBe('https://store.epicgames.com/en-US/p/plateup');
    expect(merged.linkStatus).toBe('DIRECT');
    expect(merged.valueLabel).toContain('Reg $19.99');
  });
});

describe('Bluesky RSS text/html acceptance & title-less Wario64 posts', () => {
  it('accepts XML served with text/html Content-Type and rejects real HTML webpages', async () => {
    const bskyRss = `\uFEFF<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>@wario64.bsky.social</title><item><link>https://bsky.app/profile/did:plc:knj5sw5al3sukl6vhkpi7637/post/3abc</link><description>PlateUp! is free on Epic Games Store for the next 24 hours.&#xA;&#xA;buff.ly/6qvrYyY&#xA;#ad</description><pubDate>Mon, 21 Dec 2026 17:00:00 GMT</pubDate><guid>at://did:plc:knj5sw5al3sukl6vhkpi7637/app.bsky.feed.post/3abc</guid></item></channel></rss>`;

    expect(() => validateXmlFeedBody(bskyRss)).not.toThrow();
    const parsed = parseFeedXml(bskyRss, 10);
    expect(parsed).toHaveLength(1);
    expect(parsed[0].title).toBe('PlateUp! is free on Epic Games Store for the next 24 hours.');
    expect(parsed[0].link).toBe('https://bsky.app/profile/did:plc:knj5sw5al3sukl6vhkpi7637/post/3abc');

    const mockFetch = vi.fn(async () =>
      new Response(bskyRss, { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }),
    );
    const res = await testSingleFeed(
      { url: 'https://bsky.app/profile/did:plc:knj5sw5al3sukl6vhkpi7637/rss', feedType: 'RSS' } as Pick<
        FeedConfig,
        'url' | 'feedType'
      >,
      mockFetch as unknown as typeof fetch,
    );
    expect(res.ok).toBe(true);
    expect(res.itemCount).toBe(1);
    expect(res.sampleTitles[0]).toBe('PlateUp! is free on Epic Games Store for the next 24 hours.');

    expect(() => validateXmlFeedBody('<!doctype html><html><body>Just a webpage</body></html>')).toThrow(/HTML webpage/i);
    expect(() =>
      validateXmlFeedBody('<!doctype html><html><title>Just a moment...</title><body>cf-challenge</body></html>'),
    ).toThrow(/Cloudflare HTML challenge/i);
  });

  it('extracts Wario64 bare shortlinks as REDIRECT_PENDING, strips #ad, and keeps bsky.app as sourceUrl', () => {
    const buff = extractDirectLink({
      rawHtml: 'PlateUp! is free on Epic Games Store&#xA;buff.ly/6qvrYyY&#xA;#ad',
      itemLink: 'https://bsky.app/profile/did:plc:knj5sw5al3sukl6vhkpi7637/post/3abc1',
      merchant: 'Epic Games Store',
    });
    expect(buff).toEqual({ directUrl: 'https://buff.ly/6qvrYyY', linkStatus: 'REDIRECT_PENDING' });

    const amzn = extractDirectLink({
      rawHtml: 'Deal at Amazon amzn.to/4ka3Y7w. #ad',
      itemLink: 'https://bsky.app/profile/did:plc:knj5sw5al3sukl6vhkpi7637/post/3abc2',
      merchant: 'Amazon',
    });
    expect(amzn).toEqual({ directUrl: 'https://amzn.to/4ka3Y7w', linkStatus: 'REDIRECT_PENDING' });

    const linkAmzn = extractDirectLink({
      rawHtml: 'Check link.amazon/B0hoPzmQu #ad',
      itemLink: 'https://bsky.app/profile/did:plc:knj5sw5al3sukl6vhkpi7637/post/3abc3',
      merchant: 'Amazon',
    });
    expect(linkAmzn).toEqual({ directUrl: 'https://link.amazon/B0hoPzmQu', linkStatus: 'REDIRECT_PENDING' });

    const evaluated = evaluateRawItem({
      feedId: 'feed-wario64-bsky',
      feedName: 'Wario64 (Bluesky)',
      feedCategoryHint: 'TECH',
      rawTitle: 'PlateUp! is free on Epic Games Store for the next 24 hours. #ad',
      rawSummary: 'PlateUp! is free on Epic Games Store for the next 24 hours. buff.ly/6qvrYyY #ad',
      rawHtml: 'PlateUp! is free on Epic Games Store for the next 24 hours.&#xA;buff.ly/6qvrYyY&#xA;#ad',
      rawUrl: 'https://bsky.app/profile/did:plc:knj5sw5al3sukl6vhkpi7637/post/3abc1',
    });
    expect(evaluated).not.toBeNull();
    expect(evaluated!.cleanTitle).not.toMatch(/#ad\b/i);
    expect(evaluated!.sanitizedSummary).not.toMatch(/#ad\b/i);
    expect(evaluated!.directUrl).toBe('https://buff.ly/6qvrYyY');
    expect(evaluated!.linkStatus).toBe('REDIRECT_PENDING');
    expect(evaluated!.sourceUrl).toBe('https://bsky.app/profile/did:plc:knj5sw5al3sukl6vhkpi7637/post/3abc1');
    expect(evaluated!.lane).toBe('FREEBIE');
  });
});

describe('Editorial-feed deal/price-term gating (ToolGuyd + Wario64)', () => {
  const strictCtx = { settings: { ...DEFAULT_APP_SETTINGS, qualityMode: 'STRICT' as const, minScore: 0 }, watchRules: [] };

  it('drops ToolGuyd reviews/news at ingest and generic roundups in Strict mode while keeping concrete tool sales', () => {
    const review = evaluateRawItem({
      feedId: 'feed-toolguyd',
      feedName: 'ToolGuyd',
      feedCategoryHint: 'GEAR',
      rawTitle: 'Makita XGT Impact Wrench Review',
      rawSummary: 'Hands-on testing of the new brushless wrench.',
      rawUrl: 'https://toolguyd.com/makita-xgt-review/',
    });
    expect(review).toBeNull();

    const news = evaluateRawItem({
      feedId: 'feed-toolguyd',
      feedName: 'ToolGuyd',
      feedCategoryHint: 'GEAR',
      rawTitle: 'New Milwaukee M12 Tool Announced',
      rawSummary: 'Expected later this year.',
      rawUrl: 'https://toolguyd.com/milwaukee-m12-news/',
    });
    expect(news).toBeNull();

    const sale = evaluateRawItem({
      feedId: 'feed-toolguyd',
      feedName: 'ToolGuyd',
      feedCategoryHint: 'GEAR',
      rawTitle: 'Save $50 on Milwaukee M18 Fuel Drill Kit ($149) at Acme Tools',
      rawSummary: 'Solid tool sale this week.',
      rawUrl: 'https://toolguyd.com/milwaukee-m18-deal/',
    });
    expect(sale).not.toBeNull();
    expect(evaluateQualityGate(toDealWithSources(sale!), strictCtx).keep).toBe(true);

    const clearanceSeason = evaluateRawItem({
      feedId: 'feed-toolguyd',
      feedName: 'ToolGuyd',
      feedCategoryHint: 'GEAR',
      rawTitle: 'Tool Clearance Deals Season has Begun!',
      rawSummary: 'Time to check the aisles.',
      rawUrl: 'https://toolguyd.com/clearance-season/',
    });
    expect(clearanceSeason).toBeNull();

    const roundupWithPct = evaluateRawItem({
      feedId: 'feed-toolguyd',
      feedName: 'ToolGuyd',
      feedCategoryHint: 'GEAR',
      rawTitle: 'ToolGuyd Weekly Deals Roundup: 20% Off Select Tools',
      rawSummary: 'Multiple promos across hardware stores.',
      rawUrl: 'https://toolguyd.com/weekly-deals-roundup/',
    });
    expect(roundupWithPct).not.toBeNull();
    expect(evaluateQualityGate(toDealWithSources(roundupWithPct!), strictCtx).keep).toBe(false);
  });

  it('drops Wario64 movie/news/preorder posts in Strict mode while keeping Epic & GOG freebies', () => {
    const movie = evaluateRawItem({
      feedId: 'feed-wario64-bsky',
      feedName: 'Wario64 (Bluesky)',
      feedCategoryHint: 'TECH',
      rawTitle: 'The Legend of Zelda (Movie) Direct announced',
      rawSummary: 'Streams tomorrow morning.',
      rawUrl: 'https://bsky.app/profile/did:plc:knj5sw5al3sukl6vhkpi7637/post/zelda-direct',
    });
    expect(movie).not.toBeNull();
    expect(evaluateQualityGate(toDealWithSources(movie!), strictCtx).keep).toBe(false);

    const preorder = evaluateRawItem({
      feedId: 'feed-wario64-bsky',
      feedName: 'Wario64 (Bluesky)',
      feedCategoryHint: 'TECH',
      rawTitle: 'Switch 2 Collector Edition up for preorder ($69.99) @ Best Buy',
      rawSummary: 'Preorder live now.',
      rawUrl: 'https://bsky.app/profile/did:plc:knj5sw5al3sukl6vhkpi7637/post/preorder-1',
    });
    expect(preorder).not.toBeNull();
    expect(evaluateQualityGate(toDealWithSources(preorder!), strictCtx).keep).toBe(false);

    const epicFree = evaluateRawItem({
      feedId: 'feed-wario64-bsky',
      feedName: 'Wario64 (Bluesky)',
      feedCategoryHint: 'TECH',
      rawTitle: 'PlateUp! is free on Epic Games Store for the next 24 hours.',
      rawSummary: 'buff.ly/6qvrYyY #ad',
      rawUrl: 'https://bsky.app/profile/did:plc:knj5sw5al3sukl6vhkpi7637/post/epic-plateup',
    });
    expect(epicFree).not.toBeNull();
    expect(epicFree!.lane).toBe('FREEBIE');
    expect(evaluateQualityGate(toDealWithSources(epicFree!), strictCtx).keep).toBe(true);

    const gogFree = evaluateRawItem({
      feedId: 'feed-wario64-bsky',
      feedName: 'Wario64 (Bluesky)',
      feedCategoryHint: 'TECH',
      rawTitle: 'Circle Empires is free to own on GOG',
      rawSummary: 'Claim via buff.ly/abcdef #ad',
      rawUrl: 'https://bsky.app/profile/did:plc:knj5sw5al3sukl6vhkpi7637/post/gog-circle',
    });
    expect(gogFree).not.toBeNull();
    expect(gogFree!.lane).toBe('FREEBIE');
    expect(evaluateQualityGate(toDealWithSources(gogFree!), strictCtx).keep).toBe(true);
  });
});

describe('D1 migration 0005_feeds_v3.sql hygiene', () => {
  it('contains only plain ASCII quotes, zero -- comments, and applies cleanly on top of 0001..0004', () => {
    const migPath = path.resolve(process.cwd(), 'migrations', '0005_feeds_v3.sql');
    const sql = fs.readFileSync(migPath, 'utf8');
    expect(sql).not.toMatch(/--/);
    expect(sql).not.toMatch(/[‘’“”]/);
    expect(sql).toMatch(/INSERT OR IGNORE/i);

    const sqlite = new Database(':memory:');
    try {
      const migDir = path.resolve(process.cwd(), 'migrations');
      for (const file of fs.readdirSync(migDir).filter((f) => f.endsWith('.sql')).sort()) {
        sqlite.exec(fs.readFileSync(path.join(migDir, file), 'utf8'));
      }
      const rows = sqlite
        .prepare(`SELECT id, feed_type, enabled FROM feed_configs WHERE id IN ('feed-epic-freebies', 'feed-wario64-bsky', 'feed-toolguyd') ORDER BY id`)
        .all() as Array<{ id: string; feed_type: string; enabled: number }>;
      expect(rows).toEqual([
        { id: 'feed-epic-freebies', feed_type: 'JSON_EPIC', enabled: 1 },
        { id: 'feed-toolguyd', feed_type: 'RSS', enabled: 1 },
        { id: 'feed-wario64-bsky', feed_type: 'RSS', enabled: 1 },
      ]);
    } finally {
      sqlite.close();
    }
  });
});
