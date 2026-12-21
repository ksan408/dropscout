import { describe, expect, it } from 'vitest';
import { extractPromoCode } from '../server/engine/codeExtractor.js';

describe('codeExtractor', () => {
  it('extracts HIGH confidence explicit promo codes with digits or quotes', () => {
    expect(extractPromoCode('Anker Charger $19.99 w/ promo code: ANKER65W')).toEqual({
      code: 'ANKER65W',
      confidence: 'HIGH',
    });
    expect(extractPromoCode('Take 40% off using coupon code "SAVE40X" at checkout')).toEqual({
      code: 'SAVE40X',
      confidence: 'HIGH',
    });
    expect(extractPromoCode('Free bag w/ code TASTE26')).toEqual({
      code: 'TASTE26',
      confidence: 'HIGH',
    });
    expect(extractPromoCode('Apply code: `SPRING-25` before paying')).toEqual({
      code: 'SPRING-25',
      confidence: 'HIGH',
    });
  });

  it('extracts MED confidence looser promo matches', () => {
    expect(extractPromoCode('Use promo SUMMERDEAL on select shoes')).toEqual({
      code: 'SUMMERDEAL',
      confidence: 'MED',
    });
  });

  it('rejects stopword denylist terms', () => {
    const stopwords = ['FREE', 'SAVE', 'DEAL', 'SHIPPING', 'AMAZON', 'TARGET', 'WALMART', 'TODAY', 'CHECKOUT'];
    for (const word of stopwords) {
      expect(extractPromoCode(`Promo code: ${word}`), `should reject ${word}`).toEqual({
        code: null,
        confidence: 'NONE',
      });
    }
  });

  it('rejects lowercase prose words and pure numeric years', () => {
    expect(extractPromoCode('This coupon code works on sale items')).toEqual({
      code: null,
      confidence: 'NONE',
    });
    expect(extractPromoCode('This promo code stacks with gift cards')).toEqual({
      code: null,
      confidence: 'NONE',
    });
    expect(extractPromoCode('Use code 2026 at checkout')).toEqual({
      code: null,
      confidence: 'NONE',
    });
  });
});
