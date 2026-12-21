import { describe, expect, it } from 'vitest';
import {
  DEFAULT_APP_SETTINGS,
  type AppSettings,
  type DealUpsertInput,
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
import {
  extractCommunityScore,
  formatHttpFailure,
  parseFeedXml,
} from '../server/ingest/feedXml.js';
import {
  parseCheapSharkPayload,
  parseGamerPowerPayload,
  parseSteamSpecialsPayload,
} from '../server/ingest/jsonAdapters.js';
import { sortFeedsForPolling } from '../worker/sync.js';

const NOW = Date.parse('2026-12-21T05:00:00.000Z');

function makeDeal(overrides: Partial<DealWithSources> = {}): DealWithSources {
  return {
    id: 'deal-test',
    dedupeKey: 'url:https://example.com/deal',
    canonicalUrl: 'https://example.com/deal',
    directUrl: null,
    sourceUrl: 'https://example.com/deal',
    linkStatus: 'SOURCE_ONLY',
    linkResolvedAt: null,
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
    communityScore: null,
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

function toDealWithSources(candidate: DealUpsertInput): DealWithSources {
  const id = candidate.id ?? 'eval-deal';
  return {
    id,
    dedupeKey: candidate.dedupeKey,
    canonicalUrl: candidate.canonicalUrl,
    directUrl: candidate.directUrl ?? null,
    sourceUrl: candidate.sourceUrl ?? candidate.canonicalUrl,
    linkStatus: candidate.linkStatus ?? 'UNKNOWN',
    linkResolvedAt: candidate.linkResolvedAt ?? null,
    merchant: candidate.merchant,
    cleanTitle: candidate.cleanTitle,
    rawTitle: candidate.rawTitle,
    sanitizedSummary: candidate.sanitizedSummary,
    lane: candidate.lane,
    subCategory: candidate.subCategory,
    salePrice: candidate.salePrice,
    origPrice: candidate.origPrice,
    discountPct: candidate.discountPct,
    valueLabel: candidate.valueLabel,
    promoCode: candidate.promoCode,
    promoCodeConfidence: candidate.promoCodeConfidence,
    trapFlags: candidate.trapFlags,
    hasHardTrap: candidate.hasHardTrap,
    ruleScore: candidate.ruleScore,
    aiScore: candidate.aiScore ?? null,
    aiSummary: candidate.aiSummary ?? null,
    finalScore: candidate.finalScore,
    communityScore: candidate.communityScore ?? null,
    seenCount: candidate.seenCount,
    heatScore: candidate.heatScore,
    firstSeenAt: candidate.firstSeenAt,
    lastSeenAt: candidate.lastSeenAt,
    expiresAt: candidate.expiresAt,
    isExpired: candidate.isExpired,
    isSaved: false,
    isDismissed: false,
    sources: (candidate.sources ?? []).map((s) => ({ ...s, dealId: id })),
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

describe('Quality v2 — regression suite for real screenshot bugs', () => {
  it('1. Brownells free shipping code is SHIPPING_ONLY (not FREEBIE/GEAR_TECH), capped <= 3.0, dropped in STRICT', () => {
    const item = evaluateRawItem({
      feedId: 'feed-gun-deals',
      feedName: 'gun.deals',
      feedCategoryHint: 'GEAR',
      rawTitle: 'Free Shipping on orders $99+ with coupon code "WINTERFS99" @ Brownells',
      rawUrl: 'https://gun.deals/product/brownells-fs',
      nowMs: NOW,
    })!;
    expect(item.lane).not.toBe('FREEBIE');
    expect(item.subCategory).not.toBe('GEAR_TECH');
    expect(item.trapFlags).toContain('SHIPPING_ONLY');
    expect(item.finalScore).toBeLessThanOrEqual(3.0);
    expect(evaluateQualityGate(toDealWithSources(item), { settings: makeSettings(), watchRules: [] }).keep).toBe(false);
  });

  it('2. Anvil Mini Tape Measure $1 + Free S&H is not FREEBIE, keeps $1.00 price, blocked as filler (pro brands allowed)', () => {
    const item = evaluateRawItem({
      feedId: 'feed-slickdeals-fp',
      feedName: 'Slickdeals Frontpage',
      rawTitle: "Anvil Mini 6' SAE Tape Measure $1 + Free S&H",
      rawUrl: 'https://slickdeals.net/f/anvil-tape',
      nowMs: NOW,
    })!;
    expect(item.lane).not.toBe('FREEBIE');
    expect(item.salePrice).toBe(1);
    expect(item.valueLabel).toContain('$1.00');
    expect(item.valueLabel).not.toContain('$0.00');
    expect(evaluateQualityGate(toDealWithSources(item), { settings: makeSettings(), watchRules: [] }).keep).toBe(false);

    const proTool = makeDeal({ cleanTitle: "DeWalt 25' FatMax Tape Measure $14.99 (Reg. $29.99)", salePrice: 14.99, origPrice: 29.99, discountPct: 50 });
    expect(evaluateQualityGate(proTool, { settings: makeSettings(), watchRules: [] }).keep).toBe(true);
  });

  it('3. Split Fiction Switch 2 $29.97 with "free shipping" in description is NOT FREEBIE and preserves $29.97', () => {
    const item = evaluateRawItem({
      feedId: 'feed-slickdeals-fp',
      feedName: 'Slickdeals Frontpage',
      rawTitle: 'Split Fiction (Nintendo Switch 2) - $29.97 @ Walmart',
      rawSummary: 'Walmart has Split Fiction for $29.97 with free shipping for Walmart+ or free store pickup.',
      rawUrl: 'https://slickdeals.net/f/split-fiction',
      communityScore: 64,
      nowMs: NOW,
    })!;
    expect(item.lane).not.toBe('FREEBIE');
    expect(item.salePrice).toBe(29.97);
    expect(item.valueLabel).toContain('$29.97');
    expect(item.valueLabel).not.toContain('$0.00');
  });

  it('4. Cranberry Sauce $0.35 w/ S&S is NOT FREEBIE and is blocked as grocery junk in STRICT', () => {
    const item = evaluateRawItem({
      feedId: 'feed-slickdeals-fp',
      feedName: 'Slickdeals Frontpage',
      rawTitle: 'Select Accounts: 14-Oz Amazon Grocery Jellied Cranberry Sauce $0.35 w/ S&S',
      rawSummary: 'Free shipping with Prime.',
      rawUrl: 'https://slickdeals.net/f/cranberry',
      nowMs: NOW,
    })!;
    expect(item.lane).not.toBe('FREEBIE');
    expect(item.salePrice).toBe(0.35);
    expect(evaluateQualityGate(toDealWithSources(item), { settings: makeSettings(), watchRules: [] }).keep).toBe(false);
  });

  it('5. Unknown-brand Gihen Essential Oil Set $6 with promo code is NOT FREEBIE, capped, and blocked as junk', () => {
    const item = evaluateRawItem({
      feedId: 'feed-dealnews',
      feedName: 'DealNews',
      rawTitle: '12-Pk 10mL Gihen Aromatherapy Essential Oil Set (Various Scents) $6 w/ code KS82YPNA',
      rawSummary: 'Free shipping w/ Prime.',
      rawUrl: 'https://www.dealnews.com/gihen-oils',
      nowMs: NOW,
    })!;
    expect(item.lane).not.toBe('FREEBIE');
    expect(item.salePrice).toBe(6);
    expect(item.promoCode).toBe('KS82YPNA');
    expect(item.finalScore).toBeLessThan(8.0);
    expect(evaluateQualityGate(toDealWithSources(item), { settings: makeSettings(), watchRules: [] }).keep).toBe(false);
  });

  it('6. Editorial roundups and GG.deals weekend roundups are dropped in STRICT mode', () => {
    const roundup = evaluateRawItem({
      feedId: 'feed-9to5toys',
      feedName: '9to5Toys',
      feedCategoryHint: 'TECH',
      rawTitle: "Yesterday's Best Amazon Deals You Can Still Grab ($50+ off)",
      rawUrl: 'https://9to5toys.com/yesterdays-best',
      nowMs: NOW,
    })!;
    expect(evaluateQualityGate(toDealWithSources(roundup), { settings: makeSettings(), watchRules: [] }).keep).toBe(false);

    const ggRoundup = evaluateRawItem({
      feedId: 'feed-ggdeals-freebies',
      feedName: 'GG.deals Freebies',
      feedCategoryHint: 'FREEBIE',
      rawTitle: 'New FREE games this weekend: your comprehensive roundup',
      rawUrl: 'https://gg.deals/us/news/weekend-roundup',
      nowMs: NOW,
    })!;
    expect(evaluateQualityGate(toDealWithSources(ggRoundup), { settings: makeSettings(), watchRules: [] }).keep).toBe(false);
  });

  it('7. Generic "Up to 75% off" banner does NOT use 75% as discountPct and is dropped in STRICT', () => {
    const item = evaluateRawItem({
      feedId: 'feed-dealnews',
      feedName: 'DealNews',
      rawTitle: 'eBay Daily Deals: Up to 75% off Electronics, Beauty, Home and More',
      rawUrl: 'https://www.dealnews.com/ebay-daily-deals',
      nowMs: NOW,
    })!;
    expect(item.discountPct).toBeNull();
    expect(evaluateQualityGate(toDealWithSources(item), { settings: makeSettings(), watchRules: [] }).keep).toBe(false);
  });

  it('8. CVS Holiday Gift Sets Buy 1, get 50% off 2nd classifies as BOGO with 25% Off 2 (not 50%) and is blocked as holiday gift set junk', () => {
    const item = evaluateRawItem({
      feedId: 'feed-hip2save',
      feedName: 'Hip2Save',
      rawTitle: 'CVS Holiday Gift Sets: Buy 1, get 50% off 2nd + free shipping w/ $35',
      rawUrl: 'https://hip2save.com/cvs-holiday-gift-sets',
      nowMs: NOW,
    })!;
    expect(item.lane).toBe('BOGO');
    expect(item.discountPct).toBe(25);
    expect(item.valueLabel).toContain('25% Off 2');
    expect(item.valueLabel).not.toContain('50% Off');
    expect(evaluateQualityGate(toDealWithSources(item), { settings: makeSettings(), watchRules: [] }).keep).toBe(false);
  });

  it('9. RUN! Capri Blue Candles UNDER $15 clickbait is stripped, penalized, and dropped in STRICT', () => {
    const item = evaluateRawItem({
      feedId: 'feed-hip2save',
      feedName: 'Hip2Save',
      rawTitle: 'RUN! Capri Blue Candles UNDER $15 & Get Them by Christmas!',
      rawUrl: 'https://hip2save.com/capri-blue-candles',
      nowMs: NOW,
    })!;
    expect(item.cleanTitle).not.toMatch(/^RUN!/i);
    expect(evaluateQualityGate(toDealWithSources(item), { settings: makeSettings(), watchRules: [] }).keep).toBe(false);
  });

  it('10. *HOT* OLLY Body Wash $3.31 (Reg. $10!) computes 67% Off accurately, strips *HOT*, and is blocked in STRICT', () => {
    const item = evaluateRawItem({
      feedId: 'feed-hip2save',
      feedName: 'Hip2Save',
      rawTitle: '*HOT* OLLY Body Wash only $3.31 shipped (Reg. $10!)',
      rawUrl: 'https://hip2save.com/olly-body-wash',
      nowMs: NOW,
    })!;
    expect(item.cleanTitle).not.toMatch(/^\*HOT\*/i);
    expect(item.salePrice).toBe(3.31);
    expect(item.origPrice).toBe(10);
    expect(item.discountPct).toBe(67);
    expect(evaluateQualityGate(toDealWithSources(item), { settings: makeSettings(), watchRules: [] }).keep).toBe(false);
  });

  it('parses Slickdeals Thumb Score, boosts score, enforces minCommunityThumbs, and enforces WOW mode bar', () => {
    const rss = `<?xml version="1.0"?><rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel><item><title>Samsung 990 Pro 2TB SSD $119.99 (Reg. $219.99)</title><link>https://slickdeals.net/f/990pro</link><description>Great SSD</description><content:encoded><![CDATA[<div>Thumb Score: +64 </div>]]></content:encoded></item></channel></rss>`;
    const parsed = parseFeedXml(rss, 5);
    expect(parsed[0].communityScore).toBe(64);
    expect(extractCommunityScore('<div>Thumb Score: +15 </div>')).toBe(15);

    const highThumbs = evaluateRawItem({
      feedId: 'feed-slickdeals-fp',
      feedName: 'Slickdeals Frontpage',
      rawTitle: 'Samsung 990 Pro 2TB NVMe SSD $119.99 (Reg. $219.99)',
      rawUrl: 'https://slickdeals.net/f/990pro',
      communityScore: 64,
      nowMs: NOW,
    })!;
    const lowThumbs = evaluateRawItem({
      feedId: 'feed-slickdeals-fp',
      feedName: 'Slickdeals Frontpage',
      rawTitle: 'Samsung 990 Pro 2TB NVMe SSD $119.99 (Reg. $219.99)',
      rawUrl: 'https://slickdeals.net/f/990pro-low',
      communityScore: 10,
      nowMs: NOW,
    })!;
    expect(highThumbs.finalScore).toBeGreaterThan(lowThumbs.finalScore);
    expect(evaluateQualityGate(toDealWithSources(highThumbs), { settings: makeSettings({ minCommunityThumbs: 25 }), watchRules: [] }).keep).toBe(true);
    expect(evaluateQualityGate(toDealWithSources(lowThumbs), { settings: makeSettings({ minCommunityThumbs: 25 }), watchRules: [] }).keep).toBe(false);

    // WOW mode keeps vetted thumbs / true $0 freebie / genuine B1G1 / >=45% off, rejects routine 20% off
    const routine20 = makeDeal({ salePrice: 80, origPrice: 100, discountPct: 20, communityScore: null, finalScore: 7.0 });
    const big50 = makeDeal({ salePrice: 50, origPrice: 100, discountPct: 50, communityScore: null, finalScore: 7.5 });
    const trueFreebie = makeDeal({ lane: 'FREEBIE', salePrice: 0, origPrice: 19.99, discountPct: 100, communityScore: null, finalScore: 8.5 });
    const b1g1 = makeDeal({ lane: 'BOGO', cleanTitle: 'Chipotle Buy 1 Get 1 Free Entree', valueLabel: 'Buy 1 Get 1 Free', communityScore: null, finalScore: 7.5 });

    const wowSettings = makeSettings({ qualityMode: 'WOW', minScore: 6.0, minCommunityThumbs: 25 });
    expect(evaluateQualityGate(routine20, { settings: wowSettings, watchRules: [] }).keep).toBe(false);
    expect(evaluateQualityGate(big50, { settings: wowSettings, watchRules: [] }).keep).toBe(true);
    expect(evaluateQualityGate(trueFreebie, { settings: wowSettings, watchRules: [] }).keep).toBe(true);
    expect(evaluateQualityGate(b1g1, { settings: wowSettings, watchRules: [] }).keep).toBe(true);
    expect(evaluateQualityGate(toDealWithSources(highThumbs), { settings: wowSettings, watchRules: [] }).keep).toBe(true);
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

describe('JSON adapters, Steam specials, diagnostics & fair feed rotation', () => {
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
      { title: 'Hollow Knight', dealID: 'hk1234', storeID: '1', salePrice: '5.24', normalPrice: '14.99', isOnSale: '1', savings: '65.04', steamRatingCount: '300000', metacriticScore: '87', steamRatingPercent: '97', steamRatingText: 'Overwhelmingly Positive' },
      { title: 'Freebie Hit', dealID: 'fh1234', storeID: '25', salePrice: '0.00', normalPrice: '19.99', isOnSale: '1', savings: '100', steamRatingCount: '500', metacriticScore: '0' },
      { title: 'Shovelware Flip', dealID: 'sw1234', storeID: '1', salePrice: '0.99', normalPrice: '9.99', isOnSale: '1', savings: '90', steamRatingCount: '12', metacriticScore: '0' },
      { title: 'Small Discount Hit', dealID: 'sd1234', storeID: '1', salePrice: '20.00', normalPrice: '40.00', isOnSale: '1', savings: '50', steamRatingCount: '5000', metacriticScore: '90' },
    ];
    const items = parseCheapSharkPayload(sample, { feedId: 'feed-cheapshark', feedName: 'CheapShark PC Deals', nowMs: NOW });
    expect(items).toHaveLength(2);
    expect(items[0].forcedMerchant).toBe('Steam');
    expect(items[0].forcedLane).toBe('COUPON');
    expect(items[1].forcedLane).toBe('FREEBIE');
    expect(items[1].forcedMerchant).toBe('Epic Games Store');
  });

  it('parses Steam featuredcategories specials with >= 50% discount only', () => {
    const payload = {
      specials: {
        items: [
          { id: 1091500, type: 0, name: 'Cyberpunk 2077', discounted: true, discount_percent: 65, original_price: 5999, final_price: 2099, discount_expiration: 1798761600 },
          { id: 1245620, type: 0, name: 'Elden Ring', discounted: true, discount_percent: 30, original_price: 5999, final_price: 4199 },
          { id: 999999, type: 0, name: 'Free Weekend Keep', discounted: true, discount_percent: 100, original_price: 1999, final_price: 0 },
        ],
      },
    };
    const items = parseSteamSpecialsPayload(payload, {
      feedId: 'feed-steam-specials',
      feedName: 'Steam Specials (50%+ Off)',
      nowMs: NOW,
    });
    expect(items).toHaveLength(2);
    expect(items[0].forcedMerchant).toBe('Steam');
    expect(items[0].forcedSalePrice).toBe(20.99);
    expect(items[0].forcedOrigPrice).toBe(59.99);
    expect(items[0].forcedDiscountPct).toBe(65);
    expect(items[0].rawUrl).toBe('https://store.steampowered.com/app/1091500');
    expect(items[1].forcedLane).toBe('FREEBIE');
    expect(items[1].forcedSalePrice).toBe(0);
  });

  it('captures cf-mitigated header and stripped plain-text body snippet on HTTP 403', () => {
    const res = new Response('<html><head><title>Just a moment...</title></head><body><script>bad()</script><h1>Just a moment...</h1><p>Enable JavaScript</p></body></html>', {
      status: 403,
      statusText: 'Forbidden',
      headers: { 'cf-mitigated': 'challenge' },
    });
    const diag = formatHttpFailure(res, '<html><head><title>Just a moment...</title></head><body><script>bad()</script><h1>Just a moment...</h1><p>Enable JavaScript</p></body></html>');
    expect(diag.statusCode).toBe(403);
    expect(diag.cfMitigated).toBe('challenge');
    expect(diag.bodySnippet).toContain('Just a moment...');
    expect(diag.bodySnippet).not.toContain('<script>');
    expect(diag.message).toContain('[cf-mitigated: challenge]');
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
