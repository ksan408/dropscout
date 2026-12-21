import type {
  DealLane,
  DealSubCategory,
  DealUpsertInput,
  FeedCategoryHint,
  PromoConfidence,
  TrapFlag,
  WatchRule,
} from '../../shared/types.js';
import { computeWatchAdjustedScore } from '../db/mappers.js';
import { sanitizeHtmlToText, sanitizeTitle, sanitizeUrl } from '../ingest/sanitizer.js';
import { normalizeDealUrl } from '../ingest/urlNormalizer.js';
import { extractPromoCode } from './codeExtractor.js';
import { extractPricing, inferMerchant, type ParsedPricing } from './dealMetadata.js';
import {
  extractPricePerRound,
  getSourceTrustScoreDelta,
  getSourceTrustTier,
  isGearOrTechDeal,
  isNonDealTechArticle,
} from './qualityGate.js';
import { detectTraps } from './trapDetector.js';

export { extractPricing, inferMerchant, type ParsedPricing };

function stableHashHex(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193 ^ 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

export interface RawFeedItemInput {
  feedId: string;
  feedName: string;
  feedCategoryHint?: FeedCategoryHint;
  rawTitle: string;
  rawSummary?: string;
  rawUrl: string;
  publishedAt?: string;
  nowMs?: number;
  forcedLane?: DealLane;
  forcedSubCategory?: DealSubCategory;
  forcedMerchant?: string;
  forcedSalePrice?: number | null;
  forcedOrigPrice?: number | null;
  forcedDiscountPct?: number | null;
  forcedValueLabel?: string;
  expiresAt?: string | null;
}

const NO_PURCHASE_RE = /\bno\s+purchase\s+(?:req(?:uired)?|necessary)\b/i;
const TRIAL_RE =
  /\b(free\s+trial|no[\s-]cost\s+trial|trial\s+membership|\d+[\s-]?day(?:s)?\s+free|\d+\s+months?\s+free)\b/i;
const BOGO_RE =
  /\b(bogo|b1g1|b2g1|b3g1|buy\s+(?:1|one|2|two|3|three|\d+)\s+get\s+(?:1|one|2|two|\d+)|buy\s+(?:\$?\d+|one|two|three)\b[^.!?;]{0,35}\bget\s+\$\d+|free\s+gift\s+with|free\s+\$?\d+\s+(?:gift\s*card|credit)\s+(?:when|with)|free\s+credit\s+when)\b/i;
const WITH_PURCHASE_RE =
  /\b(?:w\/|with)\s+(?:any\s+)?(?:\$\d+(?:\.\d{2})?\+?\s*)?(?:purchase|order)\b/i;
const FREEBIE_RE =
  /(\$0(?:\.00)?\b|\bfreebie\b|\bfree\s+sample\b|\bfree\s+game\b|\bfree\s+to\s+keep\b|\b100%\s*off\b|\bno\s+purchase\s+(?:necessary|req(?:uired)?)\b|\bfree\s+download\b|\bfree\s+food\b|\bfree\s+.{1,30}\bw\/\s*app\b|^free\b)/i;
const COUPON_RE =
  /(\[ac\]|\$\d+(?:\.\d{2})?\s*ac\b|\bafter\s+coupon\b|\bpromo\s+code\b|\bcoupon\s+code\b|\bclip\s+coupon\b|\bstackable\b|\bsubscribe\s*&\s*save\b|\bs&s\b|\bsns\b)/i;

export function classifyLane(
  title: string,
  summary = '',
  opts: { categoryHint?: FeedCategoryHint; discountPct?: number | null; hasPromoCode?: boolean } = {},
): DealLane {
  const combined = `${title} ${summary}`.trim();
  const hasNoPurchase = NO_PURCHASE_RE.test(combined);
  const discountPct = opts.discountPct ?? extractPricing(combined).discountPct;

  if (TRIAL_RE.test(title) || (TRIAL_RE.test(combined) && !/\b(?:freebie|free\s+game)\b/i.test(title))) {
    return 'TRIAL';
  }

  if (BOGO_RE.test(title) || BOGO_RE.test(combined)) {
    return 'BOGO';
  }

  // Downgrade "Free <item> w/ purchase" into BOGO unless text says no purchase required
  if (!hasNoPurchase && WITH_PURCHASE_RE.test(combined) && /\bfree\b/i.test(combined)) {
    return 'BOGO';
  }

  if (
    FREEBIE_RE.test(title) ||
    FREEBIE_RE.test(summary) ||
    (opts.categoryHint === 'FREEBIE' && /\bfree\b/i.test(title))
  ) {
    return 'FREEBIE';
  }

  if (
    COUPON_RE.test(combined) ||
    opts.hasPromoCode ||
    (discountPct !== null && discountPct >= 50)
  ) {
    return 'COUPON';
  }

  return 'OTHER';
}

export function classifySubCategory(
  lane: DealLane,
  title: string,
  summary: string,
  merchant: string,
  categoryHint?: FeedCategoryHint,
): DealSubCategory {
  const text = `${merchant} ${title} ${summary}`;
  if (/\b(gift\s*card|store credit|statement credit|cash\s*back|gc\b|reward credit|rebate credit)\b/i.test(text)) {
    return 'CREDIT';
  }
  if (
    /\b(fries|burger|pizza|coffee|espresso|burrito|bowl|taco|entree|drink|sandwich|donut|bagel|chicken|snack|grocery|groceries|chipotle|starbucks|wendy'?s|mcdonald'?s|domino'?s|dunkin|instacart)\b/i.test(
      text,
    )
  ) {
    return 'FOOD';
  }
  if (
    /\b(steam|epic games|gog|pc game|xbox|playstation|ps5|nintendo|switch|ebook|e-?book|pdf|epub|software|app|saas|streaming|paramount|kindle|coursera|digital|download|mp3|audiobook|dlc|vpn|cloud)\b/i.test(
      text,
    )
  ) {
    return 'DIGITAL';
  }
  if (isGearOrTechDeal(text, categoryHint)) {
    return 'GEAR_TECH';
  }
  if (
    /\b(sample|free shipping|mail|phone|charger|keyboard|shoe|shoes|apparel|shirt|jacket|treat|dog|cat|household|detergent|bottle|mug|sticker|merch)\b/i.test(
      text,
    )
  ) {
    return lane === 'FREEBIE' ? 'PHYSICAL' : 'RETAIL';
  }
  if (lane === 'BOGO' || lane === 'COUPON') return 'RETAIL';
  if (lane === 'TRIAL') return 'DIGITAL';
  return 'GENERAL';
}

export function computeRuleScore(params: {
  lane: DealLane;
  subCategory?: DealSubCategory;
  discountPct: number | null;
  salePrice: number | null;
  promoCodeConfidence: PromoConfidence;
  trapFlags: TrapFlag[];
  seenCount: number;
  ageHours: number;
  sourceTrustDelta?: number;
}): number {
  const baseByLane: Record<DealLane, number> = {
    FREEBIE: 7.4,
    BOGO: 6.8,
    COUPON: 6.2,
    TRIAL: 6.1,
    OTHER: 4.5,
  };
  let score = baseByLane[params.lane];
  if (params.discountPct !== null) {
    if (params.discountPct >= 80) score += 1.0;
    else if (params.discountPct >= 50) score += 0.6;
    else if (params.discountPct >= 35) score += 0.5;
    else if (params.discountPct >= 25) score += 0.2;
  }
  if (
    params.subCategory === 'GEAR_TECH' &&
    (params.salePrice !== null || (params.discountPct !== null && params.discountPct >= 20))
  ) {
    score += 0.6;
  }
  if (params.promoCodeConfidence === 'HIGH') score += 0.6;
  else if (params.promoCodeConfidence === 'MED') score += 0.25;
  score += Math.min(1.5, Math.max(0, params.seenCount - 1) * 0.6);
  score += params.sourceTrustDelta ?? 0;

  const penalties: Partial<Record<TrapFlag, number>> = {
    EXPIRED: 5.0,
    NEW_LINE_PORTIN: 3.2,
    BILL_CREDITS: 2.2,
    REBATE: 1.4,
    TRADE_IN: 0.8,
    YMMV: 0.6,
    IN_STORE_ONLY: 0.4,
    AUTO_RENEWS: 0.4,
    MEMBERSHIP_REQUIRED: 0.3,
  };
  for (const flag of params.trapFlags) {
    score -= penalties[flag] ?? 0;
  }

  if (params.ageHours > 24) {
    score -= Math.min(1.5, (params.ageHours - 24) / 48);
  }
  return Math.max(0, Math.min(10, Number(score.toFixed(1))));
}

export function computeHeatScore(finalScore: number, seenCount: number, ageHours: number): number {
  const recencyBonus = Math.max(0, 3 - Math.max(0, ageHours) / 8);
  return Number((finalScore * 0.8 + seenCount * 1.6 + recencyBonus).toFixed(2));
}

export function evaluateRawItem(
  input: RawFeedItemInput,
  watchRules: WatchRule[] = [],
): DealUpsertInput | null {
  const cleanTitle = sanitizeTitle(input.rawTitle);
  const safeUrl = sanitizeUrl(input.rawUrl);
  const canonicalUrl = safeUrl ? normalizeDealUrl(safeUrl) : null;
  if (!cleanTitle || !safeUrl || !canonicalUrl) return null;

  // Reject non-deal tech news/editorial articles at ingest
  if (isNonDealTechArticle(cleanTitle, input.feedName, input.feedCategoryHint)) {
    return null;
  }

  const sanitizedSummary = sanitizeHtmlToText(input.rawSummary ?? '', 800);
  const combined = `${cleanTitle} ${sanitizedSummary}`;
  const codeResult = extractPromoCode(combined);
  const prePricing = extractPricing(combined);
  const lane =
    input.forcedLane ??
    classifyLane(cleanTitle, sanitizedSummary, {
      categoryHint: input.feedCategoryHint,
      discountPct: input.forcedDiscountPct ?? prePricing.discountPct,
      hasPromoCode: codeResult.confidence === 'HIGH',
    });
  const extractedPricing = extractPricing(combined, lane);
  const salePrice = input.forcedSalePrice !== undefined ? input.forcedSalePrice : extractedPricing.salePrice;
  const origPrice = input.forcedOrigPrice !== undefined ? input.forcedOrigPrice : extractedPricing.origPrice;
  const discountPct = input.forcedDiscountPct !== undefined ? input.forcedDiscountPct : extractedPricing.discountPct;
  let valueLabel = input.forcedValueLabel ?? extractedPricing.valueLabel;

  const merchant = input.forcedMerchant || inferMerchant(cleanTitle, canonicalUrl);
  const subCategory =
    input.forcedSubCategory ??
    classifySubCategory(lane, cleanTitle, sanitizedSummary, merchant, input.feedCategoryHint);
  const traps = detectTraps(combined, lane);

  if (
    (subCategory === 'GEAR_TECH' ||
      input.feedCategoryHint === 'GEAR' ||
      /gun\.deals/i.test(input.feedName)) &&
    !valueLabel.includes('/rd')
  ) {
    const cpr = extractPricePerRound(cleanTitle, salePrice);
    if (cpr) {
      valueLabel = valueLabel ? `${valueLabel} · ${cpr.label}` : cpr.label;
    }
  }

  const nowMs = input.nowMs ?? Date.now();
  const parsedPub = input.publishedAt ? Date.parse(input.publishedAt) : NaN;
  const pubIso = Number.isFinite(parsedPub) ? new Date(parsedPub).toISOString() : new Date(nowMs).toISOString();
  const ageHours = Math.max(0, (nowMs - Date.parse(pubIso)) / 3_600_000);

  const trustTier = getSourceTrustTier(input.feedId || input.feedName);
  const sourceTrustDelta =
    trustTier !== 'STANDARD'
      ? getSourceTrustScoreDelta(trustTier)
      : getSourceTrustScoreDelta(getSourceTrustTier(input.feedName));

  const ruleScore = computeRuleScore({
    lane,
    subCategory,
    discountPct,
    salePrice,
    promoCodeConfidence: codeResult.confidence,
    trapFlags: traps.trapFlags,
    seenCount: 1,
    ageHours,
    sourceTrustDelta,
  });
  const { finalScore } = computeWatchAdjustedScore(
    { ruleScore, aiScore: null, cleanTitle, merchant, sanitizedSummary },
    watchRules,
  );
  const heatScore = computeHeatScore(finalScore, 1, ageHours);
  const hash = stableHashHex(canonicalUrl);
  const sourceId = stableHashHex(`${input.feedId}::${safeUrl}`);

  return {
    id: `deal-${hash}`,
    dedupeKey: `url:${canonicalUrl}`,
    canonicalUrl,
    merchant,
    cleanTitle,
    rawTitle: input.rawTitle.trim(),
    sanitizedSummary,
    lane,
    subCategory,
    salePrice,
    origPrice,
    discountPct,
    valueLabel,
    promoCode: codeResult.code,
    promoCodeConfidence: codeResult.confidence,
    trapFlags: traps.trapFlags,
    hasHardTrap: traps.hasHardTrap,
    ruleScore,
    aiScore: null,
    aiSummary: null,
    finalScore,
    seenCount: 1,
    heatScore,
    firstSeenAt: pubIso,
    lastSeenAt: pubIso,
    expiresAt: input.expiresAt ?? null,
    isExpired: traps.isExpired,
    sources: [
      {
        id: `src-${sourceId}`,
        feedId: input.feedId,
        feedName: input.feedName,
        sourceUrl: safeUrl,
        sourceTitle: cleanTitle,
        publishedAt: pubIso,
      },
    ],
  };
}
