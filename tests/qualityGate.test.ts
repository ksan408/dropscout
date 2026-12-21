import { describe, expect, it } from 'vitest';
import {
  DEFAULT_APP_SETTINGS,
  type AppSettings,
  type DealWithSources,
  type FeedConfig,
  type WatchRule,
} from '../shared/types.js';
import {
  evaluateQualityGate,
  extractPricePerRound,
  getSourceTrustScoreDelta,
  getSourceTrustTier,
  isGearOrTechDeal,
  isNonDealTechArticle,
} from '../server/engine/qualityGate.js';
import { evaluateRawItem } from '../server/engine/rulesEngine.js';
import { parseFeedXml } from '../server/ingest/feedXml.js';
import { parseCheapSharkPayload, parseGamerPowerPayload } from '../server/ingest/jsonAdapters.js';
import { sortFeedsForPolling } from '../worker/sync.js';

const NOW = Date.parse('2026-12-21T05:00:00.000Z');

function makeDeal(overrides: Partial<DealWithSources> = {}): DealWithSources {
  return {
    id: 'deal-test',
    dedupeKey: 'url:https://example.com/deal',
    canonicalUrl: 'https://example.com/deal',
    merchant: 'Example',
    cleanTitle: 'Sample Deal Title $19.99',
    rawTitle: 'Sample Deal Title $19.99',
    sanitizedSummary: '',
    lane: 'COUPON',
    subCategory: 'RETAIL',
    salePrice: 19.99,
    origPrice: 49.99,
    discountPct: 60,
    valueLabel: '$19.99 (Reg $49.99)',
    promoCode: null,
    promoCodeConfidence: 'NONE',
    trapFlags: [],
    hasHardTrap: false,
    ruleScore: 7.2,
    aiScore: null,
    aiSummary: null,
    finalScore: 7.2,
    seenCount: 1,
    heatScore: 8.0,
    firstSeenAt: '2026-12-21T04:00:00.000Z',
    lastSeenAt: '2026-12-21T04:00:00.000Z',
    expiresAt: null,
    isExpired: false,
    isSaved: false,
    isDismissed: false,
    sources: [
      {
        id: 'src-1',
        dealId: 'deal-test',
        feedId: 'feed-dealnews',
        feedName: 'DealNews',
        sourceUrl: 'https://www.dealnews.com/deal',
        sourceTitle: 'Sample Deal Title $19.99',
        publishedAt: '2026-12-21T04:00:00.000Z',
      },
    ],
    ...overrides,
  };
}

function makeSettings(overrides: Partial<AppSettings> = {}): AppSettings {
  return {
    ...DEFAULT_APP_SETTINGS,
    junkBlocklist: [...DEFAULT_APP_SETTINGS.junkBlocklist],
    trinketBlocklist: [...DEFAULT_APP_SETTINGS.trinketBlocklist],
    ...overrides,
  };
}

describe('qualityGate — anti-junk & signal filtering', () => {
  it('drops filler junk (snacks, cosmetics, baby, household) in STRICT mode but allows in ALL mode or when boosted', () => {
    const junkDeals = [
      makeDeal({ cleanTitle: 'Pringles Original Potato Crisps 6-Pack $4.99' }),
      makeDeal({ cleanTitle: 'Kids Weighted Plush Animal Toy 50% Off' }),
      makeDeal({ cleanTitle: 'Loreal Waterproof Mascara $3.99 AC' }),
      makeDeal({ cleanTitle: 'Bounty Paper Towels 12-Roll $18.99' }),
    ];

    for (const d of junkDeals) {
      expect(evaluateQualityGate(d, { settings: makeSettings({ qualityMode: 'STRICT' }), watchRules: [] }).keep).toBe(false);
      expect(evaluateQualityGate(d, { settings: makeSettings({ qualityMode: 'ALL' }), watchRules: [] }).keep).toBe(true);
    }

    const boostedRule: WatchRule[] = [{ id: 'w1', keyword: 'pringles', mode: 'BOOST', notify: false, minScore: 0 }];
    expect(evaluateQualityGate(junkDeals[0], { settings: makeSettings(), watchRules: boostedRule }).keep).toBe(true);
  });

  it('avoids false positives on Chipotle, Apple chips, and 1000rd ammo', () => {
    const chipotle = makeDeal({ cleanTitle: 'Chipotle: Buy 1 Get 1 Free Entree', merchant: 'Chipotle', lane: 'BOGO' });
    const appleChip = makeDeal({ cleanTitle: 'Apple Mac Mini M4 chip $499 (Save $100)', subCategory: 'GEAR_TECH' });
    const ammo1000 = makeDeal({
      cleanTitle: '9mm 115gr FMJ 1000rd Case - $219.99',
      subCategory: 'GEAR_TECH',
      sources: [{ id: 's', dealId: 'd', feedId: 'feed-gun-deals', feedName: 'gun.deals', sourceUrl: 'https://gun.deals/1', sourceTitle: '', publishedAt: '' }],
    });

    expect(evaluateQualityGate(chipotle, { settings: makeSettings(), watchRules: [] }).keep).toBe(true);
    expect(evaluateQualityGate(appleChip, { settings: makeSettings(), watchRules: [] }).keep).toBe(true);
    expect(evaluateQualityGate(ammo1000, { settings: makeSettings(), watchRules: [] }).keep).toBe(true);
  });

  it('drops gun.deals trinkets in STRICT mode unless watchlisted', () => {
    const trinkets = [
      'CA Compliant 10rd Magazine - $19.99',
      'Thin Blue Line Morale Patch - $7.99',
      'Tactical Keychain Bottle Opener - $4.99',
      'Colored Selector Switch Red - $12.99',
      'Cotton Cleaning Patch 500pk - $9.99',
      'Plastic Ammo Box 50-count - $6.99',
      'Vinyl Range Sticker Pack - $3.99',
    ];
    for (const title of trinkets) {
      const d = makeDeal({
        cleanTitle: title,
        subCategory: 'GEAR_TECH',
        sources: [{ id: 's', dealId: 'd', feedId: 'feed-gun-deals', feedName: 'gun.deals', sourceUrl: 'https://gun.deals/x', sourceTitle: title, publishedAt: '' }],
      });
      expect(evaluateQualityGate(d, { settings: makeSettings(), watchRules: [] }).keep).toBe(false);
    }

    const watchlisted = makeDeal({
      cleanTitle: 'Magpul PMAG 10rd CA Compliant - $14.99',
      subCategory: 'GEAR_TECH',
      sources: [{ id: 's', dealId: 'd', feedId: 'feed-gun-deals', feedName: 'gun.deals', sourceUrl: 'https://gun.deals/y', sourceTitle: '', publishedAt: '' }],
    });
    expect(
      evaluateQualityGate(watchlisted, {
        settings: makeSettings(),
        watchRules: [{ id: 'w', keyword: 'pmag', mode: 'BOOST', notify: false, minScore: 0 }],
      }).keep,
    ).toBe(true);
  });

  it('filters non-deal editorial articles from tech feeds and enforces OTHER minimum signal floor', () => {
    expect(isNonDealTechArticle('Hands-on with the new mechanical keyboard ecosystem', '9to5Toys', 'TECH')).toBe(true);
    expect(isNonDealTechArticle('Samsung 2TB NVMe SSD hits $99 (Save $50)', '9to5Toys', 'TECH')).toBe(false);
    expect(
      evaluateRawItem({
        feedId: 'feed-9to5toys',
        feedName: '9to5Toys',
        feedCategoryHint: 'TECH',
        rawTitle: 'Check out our favorite desk setups this week',
        rawUrl: 'https://9to5toys.com/desk-setups',
        nowMs: NOW,
      }),
    ).toBeNull();

    const lowSignalOther = makeDeal({
      lane: 'OTHER',
      discountPct: 10,
      promoCode: null,
      promoCodeConfidence: 'NONE',
      seenCount: 1,
      finalScore: 6.2,
      sources: [{ id: 's', dealId: 'd', feedId: 'feed-custom', feedName: 'Random Blog', sourceUrl: 'https://example.com/r', sourceTitle: '', publishedAt: '' }],
    });
    expect(evaluateQualityGate(lowSignalOther, { settings: makeSettings(), watchRules: [] }).keep).toBe(false);
    expect(evaluateQualityGate({ ...lowSignalOther, discountPct: 40 }, { settings: makeSettings(), watchRules: [] }).keep).toBe(true);
    expect(evaluateQualityGate({ ...lowSignalOther, promoCode: 'SAVE10', promoCodeConfidence: 'MED' }, { settings: makeSettings(), watchRules: [] }).keep).toBe(true);
    expect(evaluateQualityGate({ ...lowSignalOther, seenCount: 2 }, { settings: makeSettings(), watchRules: [] }).keep).toBe(true);
  });

  it('applies source trust tiers and raises score floor for raw/forum feeds', () => {
    expect(getSourceTrustTier('feed-slickdeals-fp')).toBe('HIGH');
    expect(getSourceTrustTier('feed-dealnews')).toBe('HIGH');
    expect(getSourceTrustTier('feed-9to5toys')).toBe('HIGH');
    expect(getSourceTrustTier('feed-doctor-of-credit')).toBe('HIGH');
    expect(getSourceTrustTier('feed-slickdeals-forum')).toBe('LOW');
    expect(getSourceTrustTier('Free Stuff Finder')).toBe('LOW');
    expect(getSourceTrustScoreDelta('HIGH')).toBeGreaterThan(0);
    expect(getSourceTrustScoreDelta('LOW')).toBeLessThan(0);

    const forumDeal = makeDeal({
      finalScore: 6.5,
      sources: [{ id: 's', dealId: 'd', feedId: 'feed-slickdeals-forum', feedName: 'Slickdeals Hot Deals Forum', sourceUrl: 'https://slickdeals.net/f/1', sourceTitle: '', publishedAt: '' }],
    });
    expect(evaluateQualityGate(forumDeal, { settings: makeSettings({ minScore: 6.0 }), watchRules: [] }).keep).toBe(false);
    expect(evaluateQualityGate({ ...forumDeal, finalScore: 7.4 }, { settings: makeSettings({ minScore: 6.0 }), watchRules: [] }).keep).toBe(true);
  });
});

describe('Gear/Tech classification & gun.deals cost-per-round parsing', () => {
  it('classifies PC hardware and firearms/shooting gear as GEAR_TECH', () => {
    expect(isGearOrTechDeal('WD Black 2TB NVMe SSD DDR5 Bundle')).toBe(true);
    expect(isGearOrTechDeal('Holosun 507C Red Dot Optic')).toBe(true);

    const pcDeal = evaluateRawItem({
      feedId: 'feed-slickdeals-fp',
      feedName: 'Slickdeals Frontpage',
      rawTitle: 'Samsung 990 Pro 2TB NVMe SSD $119.99 (Reg $199.99)',
      rawUrl: 'https://example.com/nvme',
      nowMs: NOW,
    });
    expect(pcDeal?.subCategory).toBe('GEAR_TECH');
    expect(pcDeal?.finalScore).toBeGreaterThanOrEqual(6.0);
  });

  it('parses ammo price-per-round accurately and ignores pistol/mag capacities', () => {
    expect(extractPricePerRound('CCI Blazer 9mm 115gr 500 Rounds - $89.99')).toEqual({
      rounds: 500,
      price: 89.99,
      pricePerRound: 0.18,
      label: '$0.18/rd',
    });
    expect(extractPricePerRound('Norma 12ga 250rd Case - $77.77')?.label).toBe('$0.31/rd');
    expect(extractPricePerRound('Glock 19X 9mm 17rd Pistol - $449.99')).toBeNull();

    const gunDeal = evaluateRawItem({
      feedId: 'feed-gun-deals',
      feedName: 'gun.deals',
      feedCategoryHint: 'GEAR',
      rawTitle: 'CCI Blazer 9mm 115gr FMJ 500 Rounds - $89.99',
      rawUrl: 'https://gun.deals/product/blazer-500',
      nowMs: NOW,
    });
    expect(gunDeal?.subCategory).toBe('GEAR_TECH');
    expect(gunDeal?.valueLabel).toContain('$0.18/rd');
  });
});

describe('JSON adapters, challenge detection & fair feed rotation', () => {
  it('filters GamerPower to full games unless includeExtras is enabled', () => {
    const sample = [
      { id: 1, title: 'Graveyard Keeper (Epic Games) Giveaway', worth: '$19.99', type: 'Game', status: 'Active', platforms: 'PC, Epic Games Store', open_giveaway_url: 'https://www.gamerpower.com/open/gk' },
      { id: 2, title: 'MMO Starter Loot Box Key', worth: '$5.00', type: 'DLC', status: 'Active', platforms: 'PC', open_giveaway_url: 'https://www.gamerpower.com/open/dlc' },
      { id: 3, title: 'Closed Beta Key Giveaway', worth: 'N/A', type: 'Game', status: 'Active', platforms: 'Steam', open_giveaway_url: 'https://www.gamerpower.com/open/beta' },
    ];
    const strictItems = parseGamerPowerPayload(sample, { feedId: 'feed-gamerpower', feedName: 'GamerPower Giveaways', nowMs: NOW });
    expect(strictItems).toHaveLength(1);
    expect(strictItems[0].forcedLane).toBe('FREEBIE');
    expect(strictItems[0].forcedSubCategory).toBe('DIGITAL');
    expect(strictItems[0].forcedMerchant).toBe('Epic Games Store');

    const withExtras = parseGamerPowerPayload(sample, { feedId: 'feed-gamerpower', feedName: 'GamerPower Giveaways', includeExtras: true, nowMs: NOW });
    expect(withExtras).toHaveLength(3);
  });

  it('filters CheapShark shovelware strictly at ingest', () => {
    const sample = [
      { title: 'Hollow Knight', dealID: 'hk1', storeID: '1', salePrice: '5.24', normalPrice: '14.99', isOnSale: '1', savings: '65.04', steamRatingCount: '300000', metacriticScore: '87', steamRatingPercent: '97', steamRatingText: 'Overwhelmingly Positive' },
      { title: 'Freebie Hit', dealID: 'fh1', storeID: '25', salePrice: '0.00', normalPrice: '19.99', isOnSale: '1', savings: '100', steamRatingCount: '500', metacriticScore: '0' },
      { title: 'Shovelware Flip', dealID: 'sw1', storeID: '1', salePrice: '0.99', normalPrice: '9.99', isOnSale: '1', savings: '90', steamRatingCount: '12', metacriticScore: '0' },
      { title: 'Small Discount Hit', dealID: 'sd1', storeID: '1', salePrice: '20.00', normalPrice: '40.00', isOnSale: '1', savings: '50', steamRatingCount: '5000', metacriticScore: '90' },
    ];
    const items = parseCheapSharkPayload(sample, { feedId: 'feed-cheapshark', feedName: 'CheapShark PC Deals', nowMs: NOW });
    expect(items).toHaveLength(2);
    expect(items[0].forcedMerchant).toBe('Steam');
    expect(items[0].forcedLane).toBe('COUPON');
    expect(items[1].forcedLane).toBe('FREEBIE');
    expect(items[1].forcedMerchant).toBe('Epic Games Store');
  });

  it('detects Cloudflare HTML challenge pages clearly in feedXml', () => {
    expect(() =>
      parseFeedXml('<!DOCTYPE html><html><head><title>Just a moment...</title></head><body>cf-challenge</body></html>'),
    ).toThrow(/Cloudflare|anti-bot/i);
  });

  it('sorts healthy unpolled feeds ahead of repeatedly failing feeds so Slickdeals is never starved', () => {
    const base: FeedConfig = {
      id: 'a',
      name: 'a',
      url: 'https://example.com/a',
      categoryHint: 'ALL',
      feedType: 'RSS',
      enabled: true,
      pollIntervalMin: 20,
      etag: null,
      lastModified: null,
      lastOkAt: null,
      lastError: null,
      status: 'OK',
      consecutiveFailures: 0,
      nextRetryAt: null,
      lastItemCount: 0,
    };
    const sorted = sortFeedsForPolling([
      { ...base, id: 'dead-reddit', consecutiveFailures: 4, lastOkAt: null },
      { ...base, id: 'old-ok', consecutiveFailures: 0, lastOkAt: '2026-12-20T00:00:00.000Z' },
      { ...base, id: 'slickdeals-fp', consecutiveFailures: 0, lastOkAt: null },
    ]);
    expect(sorted.map((f) => f.id)).toEqual(['slickdeals-fp', 'old-ok', 'dead-reddit']);
  });
});
