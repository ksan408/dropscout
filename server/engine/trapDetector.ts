import { HARD_TRAP_FLAGS, type DealLane, type TrapFlag } from '../../shared/types.js';

export interface TrapDetectionResult {
  trapFlags: TrapFlag[];
  hasHardTrap: boolean;
  isExpired: boolean;
}

const TRAP_PATTERNS: ReadonlyArray<{ flag: TrapFlag; pattern: RegExp }> = [
  {
    flag: 'NEW_LINE_PORTIN',
    pattern:
      /\b(new line|port[\s-]?in|switch carrier|add a line|new activation|new wireless line|number transfer)\b/i,
  },
  {
    flag: 'BILL_CREDITS',
    pattern:
      /\b(bill credits?|monthly credits?|over\s+(?:24|30|36)\s*(?:mo|mos|months?)|(?:24|36)[\s-]?mo(?:nth)?s?\s+(?:credits?|installments?|eip))\b/i,
  },
  {
    flag: 'TRADE_IN',
    pattern: /\b(trade[\s-]?in|w\/\s*trade|with\s+(?:eligible\s+)?trade)\b/i,
  },
  {
    flag: 'YMMV',
    pattern:
      /\b(ymmv|mileage may vary|select accounts?|targeted(?:\s+accounts?|\s+offers?|\s+users?)?|check your account|invite[\s-]?only|select users?|select locations?)\b/i,
  },
  {
    flag: 'IN_STORE_ONLY',
    pattern:
      /\b(in[\s-]?store only|pickup only|pick[\s-]?up only|curbside only|local pickup only|in[\s-]?club only)\b/i,
  },
  {
    flag: 'MEMBERSHIP_REQUIRED',
    pattern:
      /\b(prime only|prime members? only|walmart\+|walmart plus|dashpass|costco members?(?:hip)?|sam'?s club members?|plus members?|target circle 360|best buy plus|best buy total|members? only)\b/i,
  },
  {
    flag: 'REBATE',
    pattern:
      /\b(mail[\s-]?in rebate|\bmir\b|after rebate|free after rebate|\$0(?:\.00)? after rebate|after \$?\d+(?:\.\d{2})?\s+rebate|rebate form)\b/i,
  },
  {
    flag: 'EXPIRED',
    pattern:
      /(\[expired\]|\[dead\]|\b(expired|deal is dead|dead deal|oos|out of stock|sold out|no longer available)\b)/i,
  },
];

const EXPLICIT_AUTO_RENEW = /\b(auto[\s-]?renew(?:s|al|ing)?|renews at|billed monthly after)\b/i;
const NO_CARD_OPT_OUT =
  /\b(no (?:credit |debit )?card(?: required| needed)?|no cc required|auto[\s-]?cancel(?:s|ed|led)?|does not auto[\s-]?renew|won'?t auto[\s-]?renew)\b/i;

export function detectTraps(
  text: string,
  lane: DealLane,
  opts: { isShippingOnly?: boolean } = {},
): TrapDetectionResult {
  const source = text ?? '';
  const flags: TrapFlag[] = [];

  for (const { flag, pattern } of TRAP_PATTERNS) {
    if (pattern.test(source)) {
      flags.push(flag);
    }
  }

  if (opts.isShippingOnly && !flags.includes('SHIPPING_ONLY')) {
    flags.push('SHIPPING_ONLY');
  }

  const shouldFlagAutoRenew =
    EXPLICIT_AUTO_RENEW.test(source) || (lane === 'TRIAL' && !NO_CARD_OPT_OUT.test(source));
  if (shouldFlagAutoRenew && !flags.includes('AUTO_RENEWS')) {
    flags.push('AUTO_RENEWS');
  }

  const isExpired = flags.includes('EXPIRED');
  const hasHardTrap = flags.some((flag) => HARD_TRAP_FLAGS.includes(flag));
  return { trapFlags: flags, hasHardTrap, isExpired };
}
