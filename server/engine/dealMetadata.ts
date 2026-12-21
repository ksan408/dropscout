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
  [/\bcostco\b/i, 'Costco'],
  [/\bnewegg\b/i, 'Newegg'],
  [/\bb&h(?:\s+photo)?\b/i, 'B&H Photo'],
  [/\bmicro\s*center\b/i, 'Micro Center'],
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

export function extractPricing(text: string, lane?: DealLane): ParsedPricing {
  const source = text ?? '';
  const origMatch = /(?:reg(?:ular)?|was|msrp|orig(?:inal)?|list)[:\s]*\$(\d+(?:,\d{3})*(?:\.\d{1,2})?)/i.exec(source);
  const origPrice = origMatch ? Number(origMatch[1].replace(/,/g, '')) : null;

  const pctMatch = /(\d{1,3})\s*%\s*off/i.exec(source);
  let discountPct = pctMatch ? Number(pctMatch[1]) : null;
  if (discountPct !== null && discountPct > 100) discountPct = null;

  const priceMatches = [...source.matchAll(/\$(\d+(?:,\d{3})*(?:\.\d{1,2})?)/g)].map((m) => ({
    value: Number(m[1].replace(/,/g, '')),
    index: m.index ?? 0,
  }));
  let salePrice: number | null = null;
  for (const pm of priceMatches) {
    const before = source.slice(Math.max(0, pm.index - 12), pm.index);
    if (/(?:reg|was|msrp|orig|list)[:\s]*$/i.test(before)) continue;
    if (origPrice !== null && pm.value === origPrice && priceMatches.length > 1) continue;
    salePrice = pm.value;
    break;
  }

  if (lane === 'FREEBIE' && (salePrice === null || /\b100%\s*off\b|\$0(?:\.00)?\b|\bfree\b/i.test(source))) {
    salePrice = 0;
  }

  if (salePrice !== null && origPrice !== null && origPrice > 0 && salePrice < origPrice) {
    discountPct = Math.round(((origPrice - salePrice) / origPrice) * 100);
  } else if (lane === 'FREEBIE' && discountPct === null) {
    discountPct = 100;
  }

  const fmt = (n: number) => `$${n.toFixed(2)}`;
  let valueLabel = '';
  if (lane === 'BOGO') {
    const b2 = /\b(b2g1|buy\s*(?:2|two)\s*get\s*(?:1|one))\b/i.test(source);
    const gc = /get\s*\$(\d+)\s*(?:gift\s*card|credit)/i.exec(source);
    valueLabel = gc ? `Free $${gc[1]} Credit` : b2 ? 'Buy 2 Get 1 Free' : 'Buy 1 Get 1';
  } else if (salePrice === 0 && origPrice !== null && origPrice > 0) {
    valueLabel = `$0.00 (Reg ${fmt(origPrice)})`;
  } else if (salePrice === 0) {
    valueLabel = lane === 'TRIAL' ? 'Free Trial' : '$0.00 Free';
  } else if (salePrice !== null && origPrice !== null && origPrice > salePrice) {
    valueLabel = `${fmt(salePrice)} (Reg ${fmt(origPrice)})`;
  } else if (discountPct !== null) {
    valueLabel = `${discountPct}% Off`;
  } else if (salePrice !== null) {
    valueLabel = fmt(salePrice);
  }

  return { salePrice, origPrice, discountPct, valueLabel };
}

export function inferMerchant(title: string, canonicalUrl: string): string {
  for (const [pattern, name] of KNOWN_MERCHANTS) {
    if (pattern.test(title)) return name;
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
  if (prefix && !/^(free|deal|hot|psa|ymmv|expired|bogo)$/i.test(prefix[1].trim())) {
    return prefix[1].trim();
  }

  return 'Community Deal';
}
