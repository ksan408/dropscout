import type { DealLane } from '../../shared/types.js';
import { extractHostname } from '../ingest/urlNormalizer.js';

export interface ParsedPricing {
  salePrice: number | null;
  origPrice: number | null;
  discountPct: number | null;
  valueLabel: string;
}

const AGGREGATOR_HOSTS = new Set([
  'slickdeals.net',
  'reddit.com',
  'old.reddit.com',
  'hip2save.com',
  'feedburner.com',
  'feeds.feedburner.com',
  'dealnews.com',
  '9to5toys.com',
  'techbargains.com',
  'doctorofcredit.com',
  'moneysavingmom.com',
  'gun.deals',
  'gamerpower.com',
  'cheapshark.com',
  'gg.deals',
  'bsky.app',
  'toolguyd.com',
  'tomshardware.com',
]);

const KNOWN_MERCHANTS: ReadonlyArray<[RegExp, string]> = [
  [/\bepic games(?:\s+store)?\b/i, 'Epic Games Store'],
  [/\bsteam(?:powered)?\b/i, 'Steam'],
  [/\bgog(?:\.com)?\b/i, 'GOG'],
  [/\bhumble(?:\s+store|\s+bundle)?\b/i, 'Humble Store'],
  [/\bfanatical\b/i, 'Fanatical'],
  [/\bgreen\s*man\s*gaming\b/i, 'GreenManGaming'],
  [/\bamazon\b/i, 'Amazon'],
  [/\bwalmart\b/i, 'Walmart'],
  [/\btarget\b/i, 'Target'],
  [/\bbest\s*buy\b/i, 'Best Buy'],
  [/\bgame\s*stop\b/i, 'GameStop'],
  [/\bcostco\b/i, 'Costco'],
  [/\bnewegg\b/i, 'Newegg'],
  [/\bb&h(?:\s+photo)?\b/i, 'B&H Photo'],
  [/\bmicro\s*center\b/i, 'Micro Center'],
  [/\bhome\s+depot\b/i, 'Home Depot'],
  [/\blowe'?s\b/i, "Lowe's"],
  [/\bacme\s+tools\b/i, 'Acme Tools'],
  [/\bwoot\b/i, 'Woot'],
  [/\bebay\b/i, 'eBay'],
  [/\bcvs\b/i, 'CVS'],
  [/\bwalgreens\b/i, 'Walgreens'],
  [/\bpalmetto\s+state\s+armory\b/i, 'Palmetto State Armory'],
  [/\bprimary\s+arms\b/i, 'Primary Arms'],
  [/\bmidway\s*usa\b/i, 'MidwayUSA'],
  [/\bbrownells\b/i, 'Brownells'],
  [/\bbereli\b/i, 'Bereli'],
  [/\bchipotle\b/i, 'Chipotle'],
  [/\bstarbucks\b/i, 'Starbucks'],
  [/\bwendy'?s\b/i, "Wendy's"],
  [/\bmcdonald'?s\b/i, "McDonald's"],
  [/\bdomino'?s\b/i, "Domino's"],
  [/\bdunkin'?\b/i, "Dunkin'"],
  [/\badidas\b/i, 'Adidas'],
  [/\bnike\b/i, 'Nike'],
  [/\bbarnes\s*&\s*noble\b/i, 'Barnes & Noble'],
  [/\bparamount\+?\b/i, 'Paramount+'],
  [/\binstacart\+?\b/i, 'Instacart'],
  [/\bcoursera\b/i, 'Coursera'],
  [/\buber\s*eats\b/i, 'Uber Eats'],
  [/\bdoordash\b/i, 'DoorDash'],
  [/\bt-?mobile\b/i, 'T-Mobile'],
  [/\bverizon\b/i, 'Verizon'],
  [/\bat&t\b/i, 'AT&T'],
];

const KNOWN_BRAND_RE =
  /\b(anker|apple|samsung|sony|lg\b|dell|lenovo|asus|msi\b|amd|ryzen|intel|nvidia|geforce|wd\b|western\s+digital|crucial|corsair|logitech|nintendo|playstation|xbox|bose|jbl|dewalt|milwaukee|makita|ryobi|bosch|klein|knipex|stanley|craftsman|magpul|holosun|eotech|vortex|trijicon|sig\s+sauer|glock|smith\s*&\s*wesson|cci\b|federal|blazer|norma|winchester|hornady|lego|dyson|ninja|kitchenaid|breville|garmin|gopro|sonos|sennheiser|ubiquiti|synology|starlink|adidas|nike|patagonia|north\s+face|carhartt|yeti|coleman|steam|epic\s+games|gog|humble|o'?reilly|lavazza)\b/i;

const SHIPPING_PERK_PHRASES: readonly RegExp[] = [
  /\bfree\s+(?:standard\s+|express\s+|2[\s-]?day\s+|same[\s-]?day\s+|in[\s-]?store\s+|store\s+|curbside\s+)?(?:shipping|s\s*&\s*h|s\/h|delivery|returns?|pick[\s-]?up|gift\s*wrap(?:ping)?)\b(?:\s+(?:on\s+orders?\s*(?:of\s*)?(?:over\s*)?\$\d+(?:\.\d{2})?\+?|w\/?\s*(?:prime|walmart\+|\$\d+(?:\.\d{2})?\+?)|with\s+(?:prime|walmart\+|\$\d+(?:\.\d{2})?\+?)|over\s+\$\d+(?:\.\d{2})?\+?))?/gi,
  /\bships?\s+free\b(?:\s+(?:w\/|with|on|over)\s*[^.!?;,]{0,24})?/gi,
  /\bshipping\s+is\s+free\b(?:\s+(?:w\/|with|on|over)\s*[^.!?;,]{0,24})?/gi,
  /\bfree\s+(?:w\/|with)\s+prime\b/gi,
];

const SHIPPING_PROMO_TRIGGER_RE =
  /\b(free\s+(?:standard\s+|express\s+|2[\s-]?day\s+)?(?:shipping|s\s*&\s*h|s\/h|delivery)|ships?\s+free|shipping\s+is\s+free)\b/i;

export function stripShippingAndPerkPhrases(text: string): string {
  let out = text ?? '';
  for (const re of SHIPPING_PERK_PHRASES) {
    out = out.replace(re, ' ');
  }
  return out.replace(/\s+/g, ' ').trim();
}

export function isShippingOnlyPromo(title: string): boolean {
  const source = (title ?? '').trim();
  if (!SHIPPING_PROMO_TRIGGER_RE.test(source)) return false;

  const stripped = stripShippingAndPerkPhrases(source)
    .replace(/(?:with|w\/|use|using|apply)?\s*(?:promo|coupon|discount)?\s*\bcode\b\s*[:=]?\s*["'`\[]?[A-Za-z0-9_-]{3,24}["'`\]]?/gi, ' ')
    .replace(/\bon\s+orders?\s*(?:of\s*)?(?:over\s*)?\$\d+(?:\.\d{2})?\+?/gi, ' ')
    .replace(/\b(?:w\/|with|over)\s*\$\d+(?:\.\d{2})?\+?\s*(?:orders?|purchase|min(?:imum)?)?/gi, ' ')
    .replace(/@\s*[A-Za-z0-9&'.+\- ]{2,30}$/i, ' ')
    .replace(/^[A-Za-z0-9&'.+\- ]{2,26}:\s+/i, ' ')
    .replace(/[+&|,.\-–—!?:;()[\]"']/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!stripped) return true;
  if (/\$\d|\d{1,3}\s*%\s*off|\bbogo\b|\bb\d+g\d+\b|\bbuy\s+\d|\bfree\b/i.test(stripped)) {
    return false;
  }
  const leftoverWords = stripped
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !/^(with|on|for|at|all|any|sitewide|storewide|orders?|now|today|only|plus|the|and|your)$/i.test(w));
  return leftoverWords.length <= 1;
}

export function isKnownBrand(text: string, merchant = ''): boolean {
  const combined = `${merchant} ${text}`;
  if (KNOWN_BRAND_RE.test(combined)) return true;
  // Treat major non-marketplace retailers (excluding Amazon/eBay third-party spam) as recognized
  const m = merchant.trim().toLowerCase();
  if (m && !['amazon', 'ebay', 'community deal'].includes(m)) {
    if (KNOWN_MERCHANTS.some(([, name]) => name.toLowerCase() === m)) {
      return true;
    }
  }
  return false;
}

const ORIG_PRICE_RE =
  /(?:reg(?:ular)?\.?|was|msrp|orig(?:inal)?\.?|list)[:\s]*\$(\d+(?:,\d{3})*(?:\.\d{1,2})?)/i;
const SKIP_BEFORE_PRICE_RE =
  /(?:reg(?:ular)?\.?|was|msrp|orig(?:inal)?\.?|list|under|over|orders?(?:\s+of)?|spend|min(?:imum)?|save|w\/\s*orders?|on\s+orders?|purchase\s+of|w\/|with)[:\s]*$/i;
const SKIP_AFTER_PRICE_RE = /^\s*(?:\+?\s*(?:orders?|min(?:imum)?|purchase)|off\b|(?:gift\s*card|credit|rebate|bonus|cash\s*back)\b)/i;
const BOGO_PCT_RE =
  /\b(?:b1g1|bogo|buy\s+(?:1|one)\s*,?\s*get\s+(?:(?:1|one|the\s+2nd|2nd|second)\s+)?)\s*(\d{1,2})\s*%\s*off(?:\s+(?:the\s+)?(?:2nd|second))?/i;

function extractVerifiedDiscountPct(source: string): number | null {
  for (const m of source.matchAll(/(\d{1,3})\s*%\s*off/gi)) {
    const pct = Number(m[1]);
    if (!Number.isFinite(pct) || pct <= 0 || pct > 100) continue;
    const idx = m.index ?? 0;
    const before = source.slice(Math.max(0, idx - 14), idx);
    if (/\bup\s+to\s*$/i.test(before)) continue;
    return pct;
  }
  return null;
}

function extractSalePriceFromText(source: string, origPrice: number | null): number | null {
  const matches = [...source.matchAll(/\$(\d+(?:,\d{3})*(?:\.\d{1,2})?)/g)].map((m) => ({
    value: Number(m[1].replace(/,/g, '')),
    index: m.index ?? 0,
    end: (m.index ?? 0) + m[0].length,
  }));
  for (const pm of matches) {
    const before = source.slice(Math.max(0, pm.index - 20), pm.index);
    const after = source.slice(pm.end, pm.end + 22);
    if (SKIP_BEFORE_PRICE_RE.test(before)) continue;
    if (SKIP_AFTER_PRICE_RE.test(after)) continue;
    if (origPrice !== null && pm.value === origPrice && matches.length > 1) continue;
    return pm.value;
  }
  return null;
}

export function extractPricing(
  text: string,
  lane?: DealLane,
  summaryFallback = '',
): ParsedPricing {
  const cleanPrimary = stripShippingAndPerkPhrases(text ?? '');
  const cleanFallback = summaryFallback ? stripShippingAndPerkPhrases(summaryFallback) : '';

  const origMatch = ORIG_PRICE_RE.exec(cleanPrimary) ?? (cleanFallback ? ORIG_PRICE_RE.exec(cleanFallback) : null);
  const origPrice = origMatch ? Number(origMatch[1].replace(/,/g, '')) : null;

  let discountPct = extractVerifiedDiscountPct(cleanPrimary);
  let salePrice = extractSalePriceFromText(cleanPrimary, origPrice);

  if (lane === 'FREEBIE') {
    const explicitZeroAfter = /\$0(?:\.00)?\s+after\b|\bfree\s+after\s+(?:rebate|mir|mail[\s-]?in\s+rebate|credits?)\b/i.test(
      cleanPrimary,
    );
    if (salePrice === null || salePrice === 0 || explicitZeroAfter) {
      salePrice = 0;
    }
  }

  // Always recompute exact discount percentage when both salePrice and origPrice exist
  if (salePrice !== null && origPrice !== null && origPrice > 0 && salePrice < origPrice) {
    discountPct = Math.round(((origPrice - salePrice) / origPrice) * 100);
  } else if (lane === 'FREEBIE' && salePrice === 0 && discountPct === null) {
    discountPct = 100;
  }

  const fmt = (n: number) => `$${n.toFixed(2)}`;
  let valueLabel = '';
  if (lane === 'BOGO') {
    const pctBogo = BOGO_PCT_RE.exec(cleanPrimary) ?? (cleanFallback ? BOGO_PCT_RE.exec(cleanFallback) : null);
    const b2 = /\b(b2g1|buy\s*(?:2|two)\s*get\s*(?:1|one))\b/i.test(cleanPrimary);
    const gc = /get\s*\$(\d+)\s*(?:gift\s*card|credit)/i.exec(cleanPrimary);
    if (pctBogo) {
      const secondOff = Number(pctBogo[1]);
      const effectivePct = Math.round(secondOff / 2);
      discountPct = effectivePct;
      valueLabel = `B1G1 ${secondOff}% (${effectivePct}% Off 2)`;
    } else {
      valueLabel = gc ? `Free $${gc[1]} Credit` : b2 ? 'Buy 2 Get 1 Free' : 'Buy 1 Get 1';
    }
  } else if (salePrice === 0 && origPrice !== null && origPrice > 0) {
    valueLabel = `$0.00 (Reg ${fmt(origPrice)})`;
  } else if (salePrice === 0 && (lane === 'FREEBIE' || lane === 'TRIAL')) {
    valueLabel = lane === 'TRIAL' ? 'Free Trial' : '$0.00 Free';
  } else if (salePrice !== null && origPrice !== null && origPrice > salePrice) {
    valueLabel = `${fmt(salePrice)} (Reg ${fmt(origPrice)})`;
  } else if (salePrice !== null && salePrice > 0) {
    valueLabel = fmt(salePrice);
  } else if (discountPct !== null) {
    valueLabel = `${discountPct}% Off`;
  }

  return { salePrice, origPrice, discountPct, valueLabel };
}

export function inferMerchant(title: string, canonicalUrl: string): string {
  for (const [pattern, name] of KNOWN_MERCHANTS) {
    if (pattern.test(title)) return name;
  }

  const atMerchant = /@\s*([A-Za-z0-9&'.+\- ]{2,26})$/.exec(title.trim());
  if (atMerchant) {
    return atMerchant[1].trim();
  }

  const host = extractHostname(canonicalUrl);
  if (host && !AGGREGATOR_HOSTS.has(host)) {
    for (const [pattern, name] of KNOWN_MERCHANTS) {
      if (pattern.test(host)) return name;
    }
    const base = host.split('.')[0];
    if (base && base.length >= 2) {
      return base.charAt(0).toUpperCase() + base.slice(1);
    }
  }

  const prefix = /^([A-Za-z0-9&'.+\- ]{2,26}):\s+/.exec(title.trim());
  if (prefix && !/^(free|deal|hot|psa|ymmv|expired|bogo|select accounts?)$/i.test(prefix[1].trim())) {
    return prefix[1].trim();
  }

  return 'Community Deal';
}
