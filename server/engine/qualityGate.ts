import type {
  AppSettings,
  DealWithSources,
  FeedCategoryHint,
  QualityMode,
  WatchRule,
} from '../../shared/types.js';

export type SourceTrustTier = 'HIGH' | 'STANDARD' | 'LOW';

const HIGH_TRUST_IDS = new Set([
  'feed-slickdeals-fp',
  'feed-dealnews',
  'feed-9to5toys',
  'feed-doctor-of-credit',
  'feed-gamerpower',
  'feed-cheapshark',
]);

const LOW_TRUST_IDS = new Set(['feed-slickdeals-forum']);

const HIGH_TRUST_NAME_RE =
  /\b(slickdeals\s+frontpage|dealnews|9to5toys|doctor\s+of\s+credit|gamerpower|cheapshark)\b/i;
const LOW_TRUST_NAME_RE = /\b(hot\s+deals\s+forum|free\s*stuff\s*finder|freestufffinder)\b/i;

export function getSourceTrustTier(feedIdOrName: string): SourceTrustTier {
  const value = feedIdOrName.trim();
  if (!value) return 'STANDARD';
  if (HIGH_TRUST_IDS.has(value) || HIGH_TRUST_NAME_RE.test(value)) return 'HIGH';
  if (LOW_TRUST_IDS.has(value) || LOW_TRUST_NAME_RE.test(value)) return 'LOW';
  return 'STANDARD';
}

export function getSourceTrustScoreDelta(tier: SourceTrustTier): number {
  if (tier === 'HIGH') return 0.7;
  if (tier === 'LOW') return -0.8;
  return 0;
}

const PC_TECH_RE =
  /\b(ssd|nvme|m\.2|ddr4|ddr5|gpu|rtx(?:\s*\d{4})?|rx\s*[679]\d{3}|geforce|radeon|monitor|ryzen|cpu|ram|psu|power\s+supply|laptop|macbook|thinkpad|ups\b|nas\b|motherboard|mini\s*pc|mechanical\s+keyboard)\b/i;

const FIREARM_GEAR_RE =
  /(?:(?<![a-z0-9])(?:\.223|\.22\s*lr|\.45(?:\s*acp)?|\.308|9mm|5\.56(?:mm)?|6\.5\s*creedmoor|10mm|300\s*blk|12\s*ga|20\s*ga)(?![a-z0-9])|\b(?:optic|red\s+dot|holosun|eotech|vortex|trijicon|holster|mag|mags|magazine|pmag|suppressor|upper|lower|barrel|bolt|bcg|handguard|trigger|ar-?15|ammo|fmj|jhp|buckshot|pistol|rifle|shotgun|revolver)\b)/i;

export function isFirearmsOrAmmoText(text: string): boolean {
  return FIREARM_GEAR_RE.test(text ?? '');
}

export function isGearOrTechDeal(text: string, categoryHint?: FeedCategoryHint): boolean {
  if (categoryHint === 'GEAR') return true;
  const source = text ?? '';
  return PC_TECH_RE.test(source) || FIREARM_GEAR_RE.test(source);
}

export interface PricePerRoundResult {
  rounds: number;
  price: number;
  pricePerRound: number;
  label: string;
}

const ROUND_COUNT_RE =
  /\b(\d{1,3}(?:,\d{3})+|\d{2,5})\s*[-\s]?(?:rounds?|rds?|rnds?)\b/i;
const FIREARM_CAPACITY_HINT_RE =
  /\b(pistol|rifle|shotgun|revolver|handgun|carbine|mag|mags|magazine|drum)\b/i;
const EXPLICIT_AMMO_HINT_RE =
  /\b(ammo|ammunition|fmj|jhp|hollow\s*point|buckshot|birdshot|case|box|brick|shells|grain|\d+\s*gr)\b/i;

export function extractPricePerRound(
  text: string,
  salePrice?: number | null,
): PricePerRoundResult | null {
  const source = text ?? '';
  const match = ROUND_COUNT_RE.exec(source);
  if (!match) return null;
  const rounds = Number(match[1].replace(/,/g, ''));
  if (!Number.isFinite(rounds) || rounds < 20) return null;

  if (
    rounds < 50 &&
    FIREARM_CAPACITY_HINT_RE.test(source) &&
    !EXPLICIT_AMMO_HINT_RE.test(source)
  ) {
    return null;
  }

  let price: number | null =
    typeof salePrice === 'number' && Number.isFinite(salePrice) && salePrice > 0
      ? salePrice
      : null;
  if (price === null) {
    const priceMatch = /\$(\d+(?:,\d{3})*(?:\.\d{1,2})?)/.exec(source);
    if (priceMatch) {
      price = Number(priceMatch[1].replace(/,/g, ''));
    }
  }
  if (price === null || !Number.isFinite(price) || price <= 0) return null;

  const pricePerRound = price / rounds;
  if (pricePerRound < 0.01 || pricePerRound > 5.0) return null;

  return {
    rounds,
    price,
    pricePerRound: Number(pricePerRound.toFixed(4)),
    label: `$${pricePerRound.toFixed(2)}/rd`,
  };
}

const TECH_FEED_NAME_RE = /9to5toys|techbargains/i;
const TECH_DEAL_SIGNAL_RE = /(\$\d|\b\d{1,3}\s*%\s*off\b|\bsave\b|\bfree\b)/i;

export function isNonDealTechArticle(
  title: string,
  feedName: string,
  categoryHint?: FeedCategoryHint,
): boolean {
  const isTechFeed = categoryHint === 'TECH' || TECH_FEED_NAME_RE.test(feedName ?? '');
  if (!isTechFeed) return false;
  return !TECH_DEAL_SIGNAL_RE.test(title ?? '');
}

function escapeRegExp(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function buildKeywordRegex(keyword: string): RegExp {
  const normalized = keyword.trim().toLowerCase();
  if (normalized === 'chips') {
    // Avoid false positives like "Chipotle", "microchips", "Apple M4 chip", or "chip"
    return /(?<!micro)(?<!computer\s)(?<!apple\s)(?<!m\d\s)\bchips\b(?!\s*(?:and\s+salsa|set|card))/i;
  }
  if (normalized === '10rd') {
    return /(?<!\d)10[-\s]?(?:rd|rds|round|rounds)\b/i;
  }
  return new RegExp(`\\b${escapeRegExp(normalized)}\\b`, 'i');
}

function matchesAnyKeyword(haystack: string, keywords: readonly string[]): string | null {
  for (const kw of keywords) {
    const trimmed = kw.trim();
    if (!trimmed) continue;
    if (buildKeywordRegex(trimmed).test(haystack)) {
      return trimmed;
    }
  }
  return null;
}

export interface QualityGateContext {
  settings: AppSettings;
  watchRules: WatchRule[];
  qualityMode?: QualityMode;
  minScore?: number;
  savedOnly?: boolean;
  includeDismissed?: boolean;
}

export interface QualityGateResult {
  keep: boolean;
  reason?: string;
}

export function evaluateQualityGate(
  deal: DealWithSources,
  ctx: QualityGateContext,
): QualityGateResult {
  const haystack = `${deal.cleanTitle} ${deal.merchant} ${deal.sanitizedSummary}`;
  const haystackLower = haystack.toLowerCase();

  for (const rule of ctx.watchRules) {
    const kw = rule.keyword.trim().toLowerCase();
    if (rule.mode === 'HARD_MUTE' && kw && haystackLower.includes(kw)) {
      return { keep: false, reason: `hard-mute:${rule.keyword}` };
    }
  }

  if (ctx.savedOnly || ctx.includeDismissed) {
    return { keep: true };
  }

  const hasBoostMatch = ctx.watchRules.some((rule) => {
    const kw = rule.keyword.trim().toLowerCase();
    return rule.mode === 'BOOST' && Boolean(kw) && haystackLower.includes(kw);
  });

  const mode = ctx.qualityMode ?? ctx.settings.qualityMode ?? 'STRICT';
  const effectiveMinScore =
    ctx.minScore !== undefined
      ? ctx.minScore
      : mode === 'STRICT'
        ? ctx.settings.minScore
        : 0;

  if (mode === 'STRICT') {
    if (!hasBoostMatch) {
      const junkHit = matchesAnyKeyword(haystack, ctx.settings.junkBlocklist ?? []);
      if (junkHit) {
        return { keep: false, reason: `junk:${junkHit}` };
      }
    }

    const isGunOrGear =
      deal.sources.some((s) => /gun\.deals/i.test(s.feedName) || s.feedId === 'feed-gun-deals') ||
      isFirearmsOrAmmoText(haystack);
    if (isGunOrGear && !hasBoostMatch) {
      const trinketHit = matchesAnyKeyword(haystack, ctx.settings.trinketBlocklist ?? []);
      if (trinketHit) {
        return { keep: false, reason: `trinket:${trinketHit}` };
      }
    }

    const primarySource = deal.sources[0];
    if (
      primarySource &&
      deal.sources.every((s) => TECH_FEED_NAME_RE.test(s.feedName)) &&
      isNonDealTechArticle(deal.cleanTitle, primarySource.feedName)
    ) {
      return { keep: false, reason: 'non-deal-tech-article' };
    }

    const hasHighTrustSource = deal.sources.some(
      (s) => getSourceTrustTier(s.feedId) === 'HIGH' || getSourceTrustTier(s.feedName) === 'HIGH',
    );

    if (deal.lane === 'OTHER') {
      const hasCode = deal.promoCodeConfidence === 'HIGH' || deal.promoCodeConfidence === 'MED';
      const hasBigDiscount = deal.discountPct !== null && deal.discountPct >= 35;
      const hasCrossFeedHype = deal.seenCount >= 2;
      if (!hasCode && !hasBigDiscount && !hasCrossFeedHype && !hasBoostMatch && !hasHighTrustSource) {
        return { keep: false, reason: 'low-signal-other' };
      }
    }

    const allLowTrust =
      deal.sources.length > 0 &&
      deal.sources.every(
        (s) => getSourceTrustTier(s.feedId) === 'LOW' || getSourceTrustTier(s.feedName) === 'LOW',
      );
    if (allLowTrust && !hasBoostMatch && deal.seenCount < 2) {
      const lowTrustFloor = Math.max(effectiveMinScore, 7.0);
      if (deal.finalScore < lowTrustFloor) {
        return { keep: false, reason: 'low-trust-source-floor' };
      }
    }
  }

  if (effectiveMinScore > 0 && deal.finalScore < effectiveMinScore) {
    return { keep: false, reason: 'below-min-score' };
  }

  return { keep: true };
}

export function filterDealsByQuality(
  deals: DealWithSources[],
  ctx: QualityGateContext,
): DealWithSources[] {
  return deals.filter((deal) => evaluateQualityGate(deal, ctx).keep);
}
