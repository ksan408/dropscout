import {
  HARD_TRAP_FLAGS,
  type DealSource,
  type DealUpsertInput,
  type DealWithSources,
  type PromoConfidence,
  type TrapFlag,
  type WatchRule,
} from '../../shared/types.js';
import { computeWatchAdjustedScore } from '../db/mappers.js';
import { computeHeatScore, computeRuleScore } from './rulesEngine.js';

const TITLE_NOISE_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'from',
  'that',
  'this',
  'your',
  'free',
  'deal',
  'sale',
  'off',
  'code',
  'promo',
  'coupon',
  'reg',
  'was',
  'new',
  'only',
  'get',
  'buy',
]);

export function tokenizeTitle(title: string): Set<string> {
  const tokens = title
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((tok) => tok.length >= 2 && !TITLE_NOISE_WORDS.has(tok));
  return new Set(tokens);
}

export function jaccardSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersection = 0;
  for (const token of a) {
    if (b.has(token)) intersection += 1;
  }
  const union = a.size + b.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function arePricesCompatible(a: number | null, b: number | null): boolean {
  if (a === null || b === null) return true;
  const tolerance = Math.max(1, Math.max(a, b) * 0.1);
  return Math.abs(a - b) <= tolerance;
}

function confRank(conf: PromoConfidence): number {
  if (conf === 'HIGH') return 2;
  if (conf === 'MED') return 1;
  return 0;
}

const FREEBIE_TAG_NOISE_RE =
  /\((?:epic(?:\s+games(?:\s+store)?)?|steam|gog|pc|mac|linux|digital|dlc|ps[45]|xbox|switch)\)/gi;
const FREEBIE_NOISE_WORDS = new Set([
  'giveaway',
  'free',
  'keep',
  'own',
  'epic',
  'games',
  'store',
  'steam',
  'gog',
  'pc',
  'freebie',
  'game',
  'edition',
  'digital',
  'limited',
  'time',
  'today',
  'now',
  'hours',
  'hour',
  'next',
  'claim',
]);

export function tokenizeFreebieGameTitle(title: string): Set<string> {
  const cleaned = title
    .replace(FREEBIE_TAG_NOISE_RE, ' ')
    .replace(/\b(?:is\s+)?free\s+(?:on|to\s+keep|to\s+own)\b/gi, ' ');
  const tokens = cleaned
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((tok) => tok.length >= 2 && !TITLE_NOISE_WORDS.has(tok) && !FREEBIE_NOISE_WORDS.has(tok));
  return new Set(tokens);
}

export function findDuplicateDeal(
  candidate: DealUpsertInput,
  recentDeals: DealWithSources[],
  windowHours = 48,
): DealWithSources | null {
  const candidateMs = Date.parse(candidate.lastSeenAt);
  const maxWindowMs = windowHours * 3_600_000;
  const candidateTokens = tokenizeTitle(candidate.cleanTitle);
  const candidateFreebieTokens =
    candidate.lane === 'FREEBIE' ? tokenizeFreebieGameTitle(candidate.cleanTitle) : null;
  const candidateMerchant = candidate.merchant.trim().toLowerCase();
  const candidateDirect = candidate.directUrl?.trim().toLowerCase().replace(/\/+$/, '') || '';

  for (const existing of recentDeals) {
    const existingMs = Date.parse(existing.lastSeenAt);
    if (Number.isFinite(candidateMs) && Number.isFinite(existingMs)) {
      if (Math.abs(candidateMs - existingMs) > maxWindowMs) continue;
    }

    if (candidate.canonicalUrl && existing.canonicalUrl === candidate.canonicalUrl) {
      return existing;
    }

    const existingDirect = existing.directUrl?.trim().toLowerCase().replace(/\/+$/, '') || '';
    if (
      candidateDirect &&
      existingDirect &&
      candidateDirect === existingDirect &&
      arePricesCompatible(candidate.salePrice, existing.salePrice)
    ) {
      return existing;
    }

    const existingMerchant = existing.merchant.trim().toLowerCase();
    if (
      candidateMerchant !== 'community deal' &&
      candidateMerchant === existingMerchant &&
      (candidate.lane === existing.lane || candidate.lane === 'OTHER' || existing.lane === 'OTHER') &&
      arePricesCompatible(candidate.salePrice, existing.salePrice)
    ) {
      const sim = jaccardSimilarity(candidateTokens, tokenizeTitle(existing.cleanTitle));
      if (sim >= 0.65) {
        return existing;
      }
      if (candidateFreebieTokens && existing.lane === 'FREEBIE') {
        const freebieSim = jaccardSimilarity(
          candidateFreebieTokens,
          tokenizeFreebieGameTitle(existing.cleanTitle),
        );
        if (freebieSim >= 0.65) {
          return existing;
        }
      }
    }
  }

  return null;
}

export function mergeDealHit(
  existing: DealWithSources,
  incoming: DealUpsertInput,
  watchRules: WatchRule[] = [],
  nowMs = Date.now(),
): DealUpsertInput {
  const sourceMap = new Map<string, Omit<DealSource, 'dealId'>>();
  for (const src of existing.sources) {
    sourceMap.set(`${src.feedId}::${src.sourceUrl}`, {
      id: src.id,
      feedId: src.feedId,
      feedName: src.feedName,
      sourceUrl: src.sourceUrl,
      sourceTitle: src.sourceTitle,
      publishedAt: src.publishedAt,
    });
  }
  for (const src of incoming.sources ?? []) {
    const key = `${src.feedId}::${src.sourceUrl}`;
    if (!sourceMap.has(key)) {
      sourceMap.set(key, src);
    }
  }

  const mergedSources = [...sourceMap.values()];
  const seenCount = Math.max(existing.seenCount, mergedSources.length);

  const trapSet = new Set<TrapFlag>([...existing.trapFlags, ...incoming.trapFlags]);
  const trapFlags = [...trapSet];
  const isExpired = trapFlags.includes('EXPIRED');
  const hasHardTrap = trapFlags.some((flag) => HARD_TRAP_FLAGS.includes(flag));

  const useIncomingCode =
    confRank(incoming.promoCodeConfidence) > confRank(existing.promoCodeConfidence) ||
    (!existing.promoCode && Boolean(incoming.promoCode));
  const promoCode = useIncomingCode ? incoming.promoCode : existing.promoCode;
  const promoCodeConfidence = useIncomingCode
    ? incoming.promoCodeConfidence
    : existing.promoCodeConfidence;

  const firstSeenAt =
    Date.parse(incoming.firstSeenAt) < Date.parse(existing.firstSeenAt)
      ? incoming.firstSeenAt
      : existing.firstSeenAt;
  const lastSeenAt =
    Date.parse(incoming.lastSeenAt) > Date.parse(existing.lastSeenAt)
      ? incoming.lastSeenAt
      : existing.lastSeenAt;

  const sanitizedSummary =
    incoming.sanitizedSummary.length > existing.sanitizedSummary.length
      ? incoming.sanitizedSummary
      : existing.sanitizedSummary;
  const lane = existing.lane === 'OTHER' ? incoming.lane : existing.lane;
  const subCategory =
    existing.subCategory === 'GENERAL' ? incoming.subCategory : existing.subCategory;
  const ageHours = Math.max(0, (nowMs - Date.parse(lastSeenAt)) / 3_600_000);
  const communityScore =
    existing.communityScore !== null && incoming.communityScore !== null && incoming.communityScore !== undefined
      ? Math.max(existing.communityScore, incoming.communityScore)
      : (existing.communityScore ?? incoming.communityScore ?? null);

  const ruleScore = computeRuleScore({
    lane,
    subCategory,
    discountPct: existing.discountPct ?? incoming.discountPct,
    salePrice: existing.salePrice ?? incoming.salePrice,
    promoCodeConfidence,
    trapFlags,
    seenCount,
    ageHours,
    communityScore,
  });
  const { finalScore } = computeWatchAdjustedScore(
    {
      ruleScore,
      aiScore: existing.aiScore,
      cleanTitle: existing.cleanTitle,
      merchant: existing.merchant,
      sanitizedSummary,
    },
    watchRules,
  );
  const heatScore = computeHeatScore(finalScore, seenCount, ageHours);

  const linkRank = (status: DealWithSources['linkStatus'] | undefined): number => {
    if (status === 'DIRECT') return 3;
    if (status === 'REDIRECT_PENDING') return 2;
    if (status === 'SOURCE_ONLY') return 1;
    return 0;
  };
  const useIncomingLink =
    (incoming.directUrl && !existing.directUrl) ||
    (Boolean(incoming.directUrl) && linkRank(incoming.linkStatus) > linkRank(existing.linkStatus));
  const directUrl = useIncomingLink ? (incoming.directUrl ?? null) : (existing.directUrl ?? incoming.directUrl ?? null);
  const linkStatus = useIncomingLink
    ? (incoming.linkStatus ?? 'UNKNOWN')
    : existing.linkStatus !== 'UNKNOWN'
      ? existing.linkStatus
      : (incoming.linkStatus ?? 'UNKNOWN');
  const linkResolvedAt = useIncomingLink
    ? (incoming.linkResolvedAt ?? existing.linkResolvedAt ?? null)
    : (existing.linkResolvedAt ?? incoming.linkResolvedAt ?? null);
  const sourceUrl = existing.sourceUrl ?? incoming.sourceUrl ?? existing.canonicalUrl;

  const existingGenericFreeLabel = existing.valueLabel === '$0.00 Free Game' || existing.valueLabel === '$0.00 Free';
  const valueLabel =
    existingGenericFreeLabel && incoming.valueLabel && incoming.valueLabel.includes('Reg $')
      ? incoming.valueLabel
      : existing.valueLabel || incoming.valueLabel;

  return {
    id: existing.id,
    dedupeKey: existing.dedupeKey,
    canonicalUrl: existing.canonicalUrl,
    directUrl,
    sourceUrl,
    linkStatus,
    linkResolvedAt,
    merchant: existing.merchant === 'Community Deal' ? incoming.merchant : existing.merchant,
    cleanTitle: existing.cleanTitle,
    rawTitle: existing.rawTitle,
    sanitizedSummary,
    lane,
    subCategory,
    salePrice: existing.salePrice ?? incoming.salePrice,
    origPrice: existing.origPrice ?? incoming.origPrice,
    discountPct: existing.discountPct ?? incoming.discountPct,
    valueLabel,
    promoCode,
    promoCodeConfidence,
    trapFlags,
    hasHardTrap,
    ruleScore,
    aiScore: existing.aiScore,
    aiSummary: existing.aiSummary,
    finalScore,
    communityScore,
    seenCount,
    heatScore,
    firstSeenAt,
    lastSeenAt,
    expiresAt: existing.expiresAt ?? incoming.expiresAt,
    isExpired,
    isSaved: existing.isSaved,
    isDismissed: existing.isDismissed,
    sources: mergedSources,
  };
}
