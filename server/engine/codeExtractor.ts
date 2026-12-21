import type { PromoConfidence } from '../../shared/types.js';

export const PROMO_CODE_STOPWORDS = new Set<string>([
  // Required spec denylist
  'FREE',
  'SAVE',
  'DEAL',
  'OFF',
  'CODE',
  'PROMO',
  'COUPON',
  'WITH',
  'YOUR',
  'TODAY',
  'ONLY',
  'FROM',
  'HTTP',
  'HTTPS',
  'LINK',
  'THIS',
  'THAT',
  'HERE',
  'SHOP',
  'STORE',
  'SALE',
  'CART',
  'SHIPPING',
  'AMAZON',
  'TARGET',
  'WALMART',
  // Additional English false-positive stopwords
  'NONE',
  'NULL',
  'APPLY',
  'CLICK',
  'CHECK',
  'ORDER',
  'CHECKOUT',
  'ONLINE',
  'MOBILE',
  'EXTRA',
  'BONUS',
  'OFFER',
  'VALID',
  'EXPIRES',
  'BEST',
  'MORE',
  'ITEM',
  'ITEMS',
  'FIRST',
  'MEMBER',
  'MEMBERS',
  'PRIME',
  'COSTCO',
  'WORKS',
  'STACKS',
  'NEEDED',
  'REQUIRED',
  'DISCOUNT',
  'CLIP',
  'PAGE',
  'BELOW',
  'ABOVE',
  'WHEN',
  'THEN',
  'ENTER',
  'USED',
  'AUTO',
  'APPLIED',
  'SELECT',
]);

export interface CodeExtractionResult {
  code: string | null;
  confidence: PromoConfidence;
}

const PATTERN_A =
  /(?:promo|coupon|discount|voucher|offer|use|with|w\/|apply|enter)?\s*\bcode\b\s*(?:is\s+|[:=]\s*|\s+)(?:["'`\[]([A-Za-z0-9][A-Za-z0-9_-]{3,19})["'`\]]|([A-Za-z0-9][A-Za-z0-9_-]{3,19}))/gi;

const PATTERN_B =
  /\b(?:use|apply|enter|w\/|with)\s+(?:promo|coupon)\s+["'`]?([A-Za-z0-9][A-Za-z0-9_-]{3,19})["'`]?/gi;

function isValidToken(rawToken: string, isQuoted: boolean): boolean {
  if (rawToken.length < 4 || rawToken.length > 20) return false;
  if (!/[A-Za-z]/.test(rawToken)) return false; // reject pure numbers like 2026
  const upper = rawToken.toUpperCase();
  if (PROMO_CODE_STOPWORDS.has(upper)) return false;
  const hasDigit = /\d/.test(rawToken);
  const isAllLower = rawToken === rawToken.toLowerCase();
  if (isAllLower && !hasDigit && !isQuoted) return false;
  return true;
}

function rankConfidence(conf: PromoConfidence): number {
  if (conf === 'HIGH') return 2;
  if (conf === 'MED') return 1;
  return 0;
}

export function extractPromoCode(text: string): CodeExtractionResult {
  if (!text) return { code: null, confidence: 'NONE' };

  let best: CodeExtractionResult = { code: null, confidence: 'NONE' };

  PATTERN_A.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = PATTERN_A.exec(text)) !== null) {
    const quotedToken = match[1];
    const unquotedToken = match[2];
    const rawToken = quotedToken ?? unquotedToken;
    if (!rawToken) continue;

    const isQuoted = Boolean(quotedToken);
    if (!isValidToken(rawToken, isQuoted)) continue;

    const full = match[0];
    const hasExplicitTrigger =
      /[:=]|["'`\[]/.test(full) || /\b(?:promo|coupon|discount|voucher|offer)\s+code\b/i.test(full) || /w\/\s*code\b/i.test(full);
    const hasDigit = /\d/.test(rawToken);
    const isAllCaps = rawToken === rawToken.toUpperCase();

    const confidence: PromoConfidence =
      hasExplicitTrigger && (hasDigit || isAllCaps || isQuoted) ? 'HIGH' : 'MED';

    if (rankConfidence(confidence) > rankConfidence(best.confidence)) {
      best = { code: rawToken.toUpperCase(), confidence };
      if (best.confidence === 'HIGH') return best;
    }
  }

  PATTERN_B.lastIndex = 0;
  while ((match = PATTERN_B.exec(text)) !== null) {
    const rawToken = match[1];
    if (!rawToken) continue;
    const isQuoted = /["'`]/.test(match[0]);
    if (!isValidToken(rawToken, isQuoted)) continue;
    if (rankConfidence('MED') > rankConfidence(best.confidence)) {
      best = { code: rawToken.toUpperCase(), confidence: 'MED' };
    }
  }

  return best;
}
