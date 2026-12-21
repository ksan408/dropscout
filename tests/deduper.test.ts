import { describe, expect, it } from 'vitest';
import type { DealWithSources } from '../shared/types.js';
import {
  findDuplicateDeal,
  jaccardSimilarity,
  mergeDealHit,
  tokenizeTitle,
} from '../server/engine/deduper.js';

const NOW = Date.parse('2026-12-20T18:00:00.000Z');

function makeDeal(overrides: Partial<DealWithSources> = {}): DealWithSources {
  return {
    id: 'deal-1',
    dedupeKey: 'url:https://amazon.com/dp/B0ANKER65',
    canonicalUrl: 'https://amazon.com/dp/B0ANKER65',
    directUrl: 'https://amazon.com/dp/B0ANKER65',
    sourceUrl: 'https://amazon.com/dp/B0ANKER65',
    linkStatus: 'DIRECT',
    linkResolvedAt: '2026-12-20T17:00:00.000Z',
    merchant: 'Amazon',
    cleanTitle: 'Anker 65W GaN USB-C Charger $19.99',
    rawTitle: 'Anker 65W GaN USB-C Charger $19.99',
    sanitizedSummary: 'Short summary',
    lane: 'COUPON',
    subCategory: 'RETAIL',
    salePrice: 19.99,
    origPrice: 49.99,
    discountPct: 60,
    valueLabel: '$19.99 (Reg $49.99)',
    promoCode: 'ANKER10',
    promoCodeConfidence: 'MED',
    trapFlags: [],
    hasHardTrap: false,
    ruleScore: 7.0,
    aiScore: null,
    aiSummary: null,
    finalScore: 7.0,
    communityScore: null,
    seenCount: 1,
    heatScore: 8.5,
    firstSeenAt: '2026-12-20T17:00:00.000Z',
    lastSeenAt: '2026-12-20T17:00:00.000Z',
    expiresAt: null,
    isExpired: false,
    isSaved: true,
    isDismissed: false,
    sources: [
      {
        id: 'src-1',
        dealId: 'deal-1',
        feedId: 'feed-a',
        feedName: 'Slickdeals',
        sourceUrl: 'https://amazon.com/dp/B0ANKER65',
        sourceTitle: 'Anker 65W GaN USB-C Charger $19.99',
        publishedAt: '2026-12-20T17:00:00.000Z',
      },
    ],
    ...overrides,
  };
}

describe('deduper', () => {
  it('computes token overlap Jaccard similarity', () => {
    const a = tokenizeTitle('Anker 65W GaN USB-C Charger $19.99');
    const b = tokenizeTitle('Anker 65W GaN USB-C Fast Charger $19.99 AC');
    expect(jaccardSimilarity(a, b)).toBeGreaterThanOrEqual(0.65);
  });

  it('matches duplicate by exact canonical URL inside 48h window', () => {
    const existing = makeDeal();
    const candidate = makeDeal({ id: 'deal-2', cleanTitle: 'Totally different title' });
    expect(findDuplicateDeal(candidate, [existing], 48)?.id).toBe('deal-1');
  });

  it('matches duplicate by same merchant + Jaccard >= 0.65 with compatible price', () => {
    const existing = makeDeal();
    const candidate = makeDeal({
      id: 'deal-2',
      canonicalUrl: 'https://slickdeals.net/f/anker-65w',
      cleanTitle: 'Anker 65W GaN USB-C Wall Charger $19.99 AC',
    });
    expect(findDuplicateDeal(candidate, [existing], 48)?.id).toBe('deal-1');
  });

  it('does not match outside 48h window or when prices diverge sharply', () => {
    const old = makeDeal({ lastSeenAt: '2026-12-17T00:00:00.000Z' });
    const recent = makeDeal({ id: 'deal-2' });
    expect(findDuplicateDeal(recent, [old], 48)).toBeNull();

    const expensive = makeDeal({
      id: 'deal-3',
      canonicalUrl: 'https://other.example.com/anker',
      salePrice: 49.99,
    });
    expect(findDuplicateDeal(expensive, [makeDeal()], 48)).toBeNull();
  });

  it('merges distinct feed hits, boosts heat/seenCount, upgrades promo code, and keeps isSaved', () => {
    const existing = makeDeal();
    const incoming = makeDeal({
      id: 'deal-2',
      canonicalUrl: 'https://reddit.com/r/coupons/anker',
      sanitizedSummary: 'Clip on-page coupon and stack code ANKER65W at checkout.',
      promoCode: 'ANKER65W',
      promoCodeConfidence: 'HIGH',
      trapFlags: ['YMMV'],
      lastSeenAt: '2026-12-20T17:45:00.000Z',
      sources: [
        {
          id: 'src-2',
          dealId: 'deal-2',
          feedId: 'feed-b',
          feedName: 'Reddit r/coupons',
          sourceUrl: 'https://reddit.com/r/coupons/anker',
          sourceTitle: 'Anker 65W GaN USB-C Charger',
          publishedAt: '2026-12-20T17:45:00.000Z',
        },
      ],
    });

    const merged = mergeDealHit(existing, incoming, [], NOW);
    expect(merged.seenCount).toBe(2);
    expect(merged.sources).toHaveLength(2);
    expect(merged.promoCode).toBe('ANKER65W');
    expect(merged.promoCodeConfidence).toBe('HIGH');
    expect(merged.trapFlags).toContain('YMMV');
    expect(merged.isSaved).toBe(true);
    expect(merged.heatScore).toBeGreaterThan(existing.heatScore);
  });

  it('is idempotent when merging the exact same feed source URL again', () => {
    const existing = makeDeal();
    const merged = mergeDealHit(existing, makeDeal(), [], NOW);
    expect(merged.seenCount).toBe(1);
    expect(merged.sources).toHaveLength(1);
  });
});
