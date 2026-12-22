import type {
  AppSettings,
  DealWithSources,
  FeedCategoryHint,
  QualityMode,
  WatchRule,
} from '../../shared/types.js';
import { isShippingOnlyPromo, stripShippingAndPerkPhrases } from './dealMetadata.js';

export type SourceTrustTier = 'HIGH' | 'STANDARD' | 'LOW';

const HIGH_TRUST_IDS = new Set([
  'feed-slickdeals-fp',
  'feed-dealnews',
  'feed-9to5toys',
  'feed-doctor-of-credit',
  'feed-gamerpower',
  'feed-cheapshark',
  'feed-steam-specials',
  'feed-epic-freebies',
]);

const LOW_TRUST_IDS = new Set(['feed-slickdeals-forum']);

const HIGH_TRUST_NAME_RE =
  /\b(slickdeals\s+frontpage|dealnews|9to5toys|doctor\s+of\s+credit|gamerpower|cheapshark|steam\s+specials|epic\s+games\s+freebies)\b/i;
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

const EDITORIAL_BLOG_RE = /\b(toolguyd|tomshardware|tom'?s\s+hardware)\b/i;
const EDITORIAL_BLUESKY_RE = /\b(bsky\.app|bluesky|wario64)\b/i;

export function isEditorialMixedFeed(
  feedNameOrId: string,
  url = '',
): 'BLOG' | 'BLUESKY' | null {
  const combined = `${feedNameOrId ?? ''} ${url ?? ''}`;
  if (EDITORIAL_BLUESKY_RE.test(combined)) return 'BLUESKY';
  if (EDITORIAL_BLOG_RE.test(combined)) return 'BLOG';
  return null;
}

const EDITORIAL_PRICE_DEAL_TERM_RE =
  /\b(deal|deals|sale|sales|save|savings|off|discount|discounted|coupon|code|promo|low|was|reg\.?|regular|under|drop|dropped|clearance|rollback|price|special|bundle|bogo|b1g1|b2g1|buy\s+\d+\s+get)\b/i;
const EDITORIAL_STORE_PRICE_RE =
  /(?:@|\bat\b)\s*(?:amazon|walmart|target|best\s*buy|game\s*stop|newegg|b&h|home\s+depot|lowe'?s|acme\s+tools|woot|ebay|steam|gog|epic)/i;
const EDITORIAL_PCT_OFF_RE = /\b\d{1,3}\s*%\s*off\b/i;
const EDITORIAL_FREEBIE_BUNDLE_RE =
  /\b(free\s+on|free\s+to\s+own|free\s+to\s+keep|free\s+game|freebie|giveaway|bogo|b1g1|b2g1|buy\s+\d+\s+get|bundle)\b/i;
const EDITORIAL_CODE_TRIGGER_RE =
  /\b(?:promo|coupon|use|apply|w\/)\s+code\b|\bcode\s*[:=]\s*["'`\[]?[A-Z0-9_-]{3,20}/i;
const EDITORIAL_PREORDER_RE = /\b(?:up\s+for\s+pre[\s-]?order|pre[\s-]?order(?:s)?\s+(?:is|are)?\s*(?:live|open|available|up))\b/i;
const TOOLGUYD_ROUNDUP_RE =
  /\b(round[\s-]?up|weekly\s+deals?|gift\s+guide|clearance\s+deals?\s+season)\b/i;

export function hasConcreteEditorialDealSignal(
  title: string,
  summary = '',
  opts: { checkSummary?: boolean; hasPromoCode?: boolean } = {},
): boolean {
  const source = opts.checkSummary ? `${title ?? ''} ${summary ?? ''}`.trim() : (title ?? '').trim();
  if (!source) return false;

  if (opts.hasPromoCode || EDITORIAL_CODE_TRIGGER_RE.test(source)) return true;
  if (EDITORIAL_FREEBIE_BUNDLE_RE.test(source)) return true;
  if (EDITORIAL_PCT_OFF_RE.test(source)) return true;

  const hasCurrency = /\$\d+(?:,\d{3})*(?:\.\d{1,2})?/.test(source);
  if (hasCurrency) {
    if (EDITORIAL_PRICE_DEAL_TERM_RE.test(source)) return true;
    // Allow Bluesky/short deal posts like "Game $19.99 @ Amazon" while blocking un-discounted preorders
    if (EDITORIAL_STORE_PRICE_RE.test(source) && !EDITORIAL_PREORDER_RE.test(source)) return true;
  }

  return false;
}

export function isToolGuydGenericRoundup(title: string): boolean {
  const source = title ?? '';
  if (!TOOLGUYD_ROUNDUP_RE.test(source)) return false;
  return !hasConcreteExactItemPrice(source);
}

export function isNonDealEditorialPost(params: {
  feedName: string;
  feedId?: string;
  url?: string;
  title: string;
  summary?: string;
  hasPromoCode?: boolean;
}): boolean {
  const kind = isEditorialMixedFeed(`${params.feedId ?? ''} ${params.feedName}`, params.url);
  if (!kind) return false;
  return !hasConcreteEditorialDealSignal(params.title, params.summary, {
    checkSummary: kind === 'BLUESKY',
    hasPromoCode: params.hasPromoCode,
  });
}

const EDITORIAL_ROUNDUP_RE =
  /(\byesterday'?s\s+best\b|\bbest\b[^.!?;]{0,45}\bdeals?\b|\bdeals?\s+you\s+can\s+still\s+grab\b|\btop\s+(?:\d+\s+)?deals?\b|\bweekly\s+ad\b|\bround[\s-]?up\b|\bcheat\s+sheet\b|\bgift\s+guide\b|\blast[\s-]?minute\b[^.!?;]{0,45}\bdeals?\b|\bdaily\s+deals?\s*:)/i;

export function isEditorialRoundup(title: string): boolean {
  return EDITORIAL_ROUNDUP_RE.test(title ?? '');
}

const GENERIC_BANNER_RE = /(\bup\s+to\s+\d{1,3}\s*%\s*off\b|\bunder\s+\$\d+(?:\.\d{2})?\b)/i;
const SKIP_EXACT_PRICE_BEFORE_RE =
  /(?:under|over|orders?(?:\s+of)?|w\/|with|min(?:imum)?|spend|save|reg(?:ular)?\.?|was|msrp|list)[:\s]*$/i;

function hasConcreteExactItemPrice(title: string): boolean {
  const cleaned = stripShippingAndPerkPhrases(title ?? '');
  for (const m of cleaned.matchAll(/\$(\d+(?:,\d{3})*(?:\.\d{1,2})?)/g)) {
    const idx = m.index ?? 0;
    const before = cleaned.slice(Math.max(0, idx - 18), idx);
    const after = cleaned.slice(idx + m[0].length, idx + m[0].length + 14);
    if (SKIP_EXACT_PRICE_BEFORE_RE.test(before)) continue;
    if (/^\s*(?:\+?\s*orders?|off\b)/i.test(after)) continue;
    return true;
  }
  return false;
}

export function isGenericPercentOrUnderBanner(title: string): boolean {
  const source = title ?? '';
  if (!GENERIC_BANNER_RE.test(source)) return false;
  return !hasConcreteExactItemPrice(source);
}

const CLICKBAIT_HYPE_RE =
  /(\*hot\*|\brun!\s*|\bhurry!\s*|\bget\s+them\s+by\s+christmas\b|\bact\s+fast!\b|\bdon'?t\s+walk\b)/i;
const SEASONAL_FILLER_RE =
  /\b(holiday\s+gift\s+sets?|seasonal|christmas\s+(?:candy|decorations?|wreath|ornaments?))\b/i;

export function isClickbaitHype(text: string): boolean {
  return CLICKBAIT_HYPE_RE.test(text ?? '');
}

export function stripClickbaitPrefix(title: string): string {
  return (title ?? '')
    .replace(/^(?:\*hot\*|hot!|run!|hurry!|alert!)\s*/i, '')
    .trim();
}

export function isSeasonalFiller(text: string): boolean {
  return SEASONAL_FILLER_RE.test(text ?? '');
}

const PRO_TOOL_BRAND_RE =
  /\b(dewalt|milwaukee|makita|stanley|fatmax|klein|komelon|tajima|craftsman|tool\s+kit|combo\s+kit)\b/i;

const PLURALIZABLE_PHRASES = new Set([
  'holiday gift set',
  'christmas decoration',
  'essential oil',
  'pokemon card',
  'greeting card',
  'photo card',
  'action figure',
  'coloring book',
  'shoe rack',
  'crate mat',
  'polo shirt',
  'sweatshirt',
  'tape measure',
]);

function escapeRegExp(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function buildKeywordRegex(keyword: string): RegExp {
  const normalized = keyword.trim().toLowerCase();
  if (normalized === 'chips') {
    return /(?<!micro)(?<!computer\s)(?<!apple\s)(?<!m\d\s)\bchips\b(?!\s*(?:and\s+salsa|set|card))/i;
  }
  if (normalized === '10rd') {
    return /(?<!\d)10[-\s]?(?:rd|rds|round|rounds)\b/i;
  }
  if (PLURALIZABLE_PHRASES.has(normalized)) {
    return new RegExp(`\\b${escapeRegExp(normalized)}s?\\b`, 'i');
  }
  return new RegExp(`\\b${escapeRegExp(normalized)}\\b`, 'i');
}

function matchesAnyKeyword(haystack: string, keywords: readonly string[]): string | null {
  for (const kw of keywords) {
    const trimmed = kw.trim().toLowerCase();
    if (!trimmed) continue;
    if (trimmed === 'tape measure' && PRO_TOOL_BRAND_RE.test(haystack)) continue;
    if (buildKeywordRegex(trimmed).test(haystack)) {
      return trimmed;
    }
  }
  return null;
}

const GENUINE_B1G1_RE =
  /\b(b1g1\s+free|bogo\s+free|buy\s*(?:1|one)\s*,?\s*get\s*(?:1|one)\s*free|buy\s*(?:1|one)\s+get\s*(?:1|one)\b(?!\s*\d+%)|free\s+\$\d+\s*(?:gift\s*card|credit))\b/i;

export function isGenuineB1G1OrCredit(deal: Pick<DealWithSources, 'lane' | 'subCategory' | 'cleanTitle' | 'valueLabel'>): boolean {
  if (deal.lane !== 'BOGO') return false;
  if (deal.subCategory === 'CREDIT') return true;
  const text = `${deal.cleanTitle} ${deal.valueLabel}`;
  if (/\b\d{1,2}%\s*off\s*(?:2|2nd|second)\b/i.test(text)) return false;
  return GENUINE_B1G1_RE.test(text);
}

export interface QualityGateContext {
  settings: AppSettings;
  watchRules: WatchRule[];
  qualityMode?: QualityMode;
  minScore?: number;
  minCommunityThumbs?: number;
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
  const isStrictLike = mode === 'STRICT' || mode === 'WOW';
  const effectiveMinScore =
    ctx.minScore !== undefined
      ? ctx.minScore
      : isStrictLike
        ? ctx.settings.minScore
        : 0;
  const effectiveMinThumbs =
    ctx.minCommunityThumbs !== undefined
      ? ctx.minCommunityThumbs
      : isStrictLike
        ? (ctx.settings.minCommunityThumbs ?? 25)
        : 0;

  if (isStrictLike) {
    if (deal.trapFlags.includes('SHIPPING_ONLY') || isShippingOnlyPromo(deal.cleanTitle)) {
      return { keep: false, reason: 'shipping-only' };
    }

    if (isEditorialRoundup(deal.cleanTitle)) {
      return { keep: false, reason: 'editorial-roundup' };
    }

    if (isGenericPercentOrUnderBanner(deal.cleanTitle)) {
      return { keep: false, reason: 'generic-banner' };
    }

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

    const editorialKind = deal.sources.every((s) =>
      Boolean(isEditorialMixedFeed(`${s.feedId} ${s.feedName}`, s.sourceUrl)),
    )
      ? isEditorialMixedFeed(
          `${primarySource?.feedId ?? ''} ${primarySource?.feedName ?? ''}`,
          primarySource?.sourceUrl,
        )
      : null;
    if (primarySource && editorialKind && !hasBoostMatch) {
      const hasCode = deal.promoCodeConfidence === 'HIGH' || deal.promoCodeConfidence === 'MED';
      if (
        isNonDealEditorialPost({
          feedId: primarySource.feedId,
          feedName: primarySource.feedName,
          url: primarySource.sourceUrl,
          title: deal.cleanTitle,
          summary: deal.sanitizedSummary,
          hasPromoCode: hasCode,
        })
      ) {
        return { keep: false, reason: 'non-deal-editorial-post' };
      }
    }

    if (
      !hasBoostMatch &&
      deal.sources.length > 0 &&
      deal.sources.every((s) => /toolguyd/i.test(`${s.feedId} ${s.feedName} ${s.sourceUrl}`)) &&
      isToolGuydGenericRoundup(deal.cleanTitle)
    ) {
      return { keep: false, reason: 'editorial-roundup' };
    }

    if (
      !hasBoostMatch &&
      effectiveMinThumbs > 0 &&
      deal.communityScore !== null &&
      deal.communityScore !== undefined &&
      deal.communityScore < effectiveMinThumbs
    ) {
      return { keep: false, reason: 'low-community-thumbs' };
    }

    const hasHighTrustSource = deal.sources.some(
      (s) => getSourceTrustTier(s.feedId) === 'HIGH' || getSourceTrustTier(s.feedName) === 'HIGH',
    );

    if (deal.lane === 'OTHER') {
      const hasCode = deal.promoCodeConfidence === 'HIGH' || deal.promoCodeConfidence === 'MED';
      const hasBigDiscount = deal.discountPct !== null && deal.discountPct >= 35;
      const hasCrossFeedHype = deal.seenCount >= 2;
      const passedEditorialGate = editorialKind !== null;
      if (
        !hasCode &&
        !hasBigDiscount &&
        !hasCrossFeedHype &&
        !hasBoostMatch &&
        !hasHighTrustSource &&
        !passedEditorialGate
      ) {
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

    if (mode === 'WOW' && !hasBoostMatch) {
      const passesThumbs =
        deal.communityScore !== null &&
        deal.communityScore !== undefined &&
        deal.communityScore >= Math.max(1, effectiveMinThumbs);
      const passesTrueFreebie =
        deal.lane === 'FREEBIE' &&
        (deal.salePrice === 0 || deal.salePrice === null) &&
        !deal.hasHardTrap;
      const passesGenuineBogo = isGenuineB1G1OrCredit(deal);
      const passesVerifiedDiscount =
        deal.salePrice !== null &&
        deal.salePrice > 0 &&
        deal.discountPct !== null &&
        deal.discountPct >= 45;

      if (!passesThumbs && !passesTrueFreebie && !passesGenuineBogo && !passesVerifiedDiscount) {
        return { keep: false, reason: 'below-wow-bar' };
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
