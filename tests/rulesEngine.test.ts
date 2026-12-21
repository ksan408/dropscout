import { describe, expect, it } from 'vitest';
import {
  classifyLane,
  classifySubCategory,
  evaluateRawItem,
  extractPricing,
  inferMerchant,
} from '../server/engine/rulesEngine.js';

const FIXED_NOW = Date.parse('2026-12-20T18:00:00.000Z');

describe('rulesEngine', () => {
  it('classifies FREEBIE vs BOGO vs TRIAL vs COUPON in priority order', () => {
    expect(classifyLane('Epic Games: Frosthaven PC 100% Off Free Game')).toBe('FREEBIE');
    expect(classifyLane("Wendy's: Free Any Size Fries w/ App (No Purchase Req)")).toBe('FREEBIE');
    expect(classifyLane('Free Cheeseburger w/ $5 purchase in app')).toBe('BOGO');
    expect(classifyLane('Chipotle Buy 1 Get 1 Free Entree')).toBe('BOGO');
    expect(classifyLane('Buy 2 Household Items Get $15 Target GiftCard')).toBe('BOGO');
    expect(classifyLane('Paramount+ 30-Day Free Trial Membership')).toBe('TRIAL');
    expect(classifyLane('Anker 65W Charger $19.99 AC (Reg $49.99)')).toBe('COUPON');
    expect(classifyLane('Widget 55% Off Clearance')).toBe('COUPON');
    expect(classifyLane('Weekly Tech News Roundup')).toBe('OTHER');
  });

  it('classifies all 6 sub_category buckets accurately', () => {
    expect(classifySubCategory('FREEBIE', 'Steam Free Game Download', '', 'Steam')).toBe('DIGITAL');
    expect(classifySubCategory('FREEBIE', 'Free Sticker & Tote Bag Sample + Free Shipping', '', 'PrintCo')).toBe('PHYSICAL');
    expect(classifySubCategory('BOGO', 'Buy 1 Get 1 Free Burrito Bowl', '', 'Chipotle')).toBe('FOOD');
    expect(classifySubCategory('COUPON', 'Extra 40% Off Outlet Shoes', '', 'Adidas')).toBe('RETAIL');
    expect(classifySubCategory('BOGO', 'Buy 2 Get $15 Target GiftCard', '', 'Target')).toBe('CREDIT');
    expect(classifySubCategory('OTHER', 'Seasonal Event Summary', '', 'Community Deal')).toBe('GENERAL');
  });

  it('extracts pricing and computes discount percentages', () => {
    expect(extractPricing('$19.99 AC (Reg $49.99)', 'COUPON')).toEqual({
      salePrice: 19.99,
      origPrice: 49.99,
      discountPct: 60,
      valueLabel: '$19.99 (Reg $49.99)',
    });
    expect(extractPricing('100% Off (Reg $29.99)', 'FREEBIE')).toEqual({
      salePrice: 0,
      origPrice: 29.99,
      discountPct: 100,
      valueLabel: '$0.00 (Reg $29.99)',
    });
  });

  it('never labels aggregator domains as the merchant', () => {
    expect(inferMerchant('Great headphones deal', 'https://slickdeals.net/f/123')).toBe('Community Deal');
    expect(inferMerchant('Great headphones deal', 'https://www.reddit.com/r/deals/comments/abc')).toBe('Community Deal');
    expect(inferMerchant('Steam: Portal Free to Keep', 'https://www.reddit.com/r/FreeGameFindings/123')).toBe('Steam');
    expect(inferMerchant('Anker: 65W Charger', 'https://anker.com/p/65w')).toBe('Anker');
  });

  it('runs end-to-end Pass 1 evaluation including watch BOOST score adjustment', () => {
    const deal = evaluateRawItem(
      {
        feedId: 'feed-reddit-fgf',
        feedName: 'Reddit r/FreeGameFindings',
        feedCategoryHint: 'FREEBIE',
        rawTitle: '<b>Steam: Indie Strategy Game Free to Keep</b>',
        rawSummary: '<script>bad()</script>Use code: `INDIE26` Reg $19.99',
        rawUrl: 'https://store.steampowered.com/app/999/?utm_source=reddit',
        publishedAt: '2026-12-20T17:30:00.000Z',
        nowMs: FIXED_NOW,
      },
      [{ id: 'w1', keyword: 'Steam', mode: 'BOOST', notify: true, minScore: 7 }],
    );

    expect(deal).not.toBeNull();
    expect(deal?.canonicalUrl).toBe('https://store.steampowered.com/app/999');
    expect(deal?.cleanTitle).toBe('Steam: Indie Strategy Game Free to Keep');
    expect(deal?.sanitizedSummary).not.toContain('script');
    expect(deal?.lane).toBe('FREEBIE');
    expect(deal?.subCategory).toBe('DIGITAL');
    expect(deal?.merchant).toBe('Steam');
    expect(deal?.promoCode).toBe('INDIE26');
    expect(deal?.promoCodeConfidence).toBe('HIGH');
    expect(deal?.finalScore).toBeGreaterThanOrEqual(deal!.ruleScore);
  });

  it('penalizes carrier trap freebies heavily while keeping lane FREEBIE', () => {
    const deal = evaluateRawItem({
      feedId: 'f1',
      feedName: 'Test Feed',
      rawTitle: 'FREE Flagship Phone w/ New Line Port-In & Trade-In (36 mo Bill Credits)',
      rawUrl: 'https://carrier.example.com/phone',
      publishedAt: '2026-12-20T17:45:00.000Z',
      nowMs: FIXED_NOW,
    });
    expect(deal?.lane).toBe('FREEBIE');
    expect(deal?.hasHardTrap).toBe(true);
    expect(deal?.ruleScore).toBeLessThan(3);
  });
});
