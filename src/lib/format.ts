import DOMPurify from 'dompurify';
import type { Deal, DealLane, TrapFlag } from './types.js';

export function safeExternalUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.href : null;
  } catch {
    return null;
  }
}

export function extractDisplayDomain(raw: string | null | undefined): string | null {
  const safe = safeExternalUrl(raw);
  if (!safe) return null;
  try {
    return new URL(safe).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return null;
  }
}

export interface DealLinkInfo {
  bestUrl: string | null;
  sourceUrl: string | null;
  isDirect: boolean;
  directDomain: string | null;
  showSourceLink: boolean;
  primaryLabel: string;
}

export function getDealLinkInfo(
  deal: Pick<Deal, 'directUrl' | 'sourceUrl' | 'canonicalUrl' | 'linkStatus' | 'merchant'>,
): DealLinkInfo {
  const directSafe = safeExternalUrl(deal.directUrl);
  const sourceSafe = safeExternalUrl(deal.sourceUrl) ?? safeExternalUrl(deal.canonicalUrl);
  const isDirect = Boolean(directSafe && deal.linkStatus === 'DIRECT');
  const bestUrl = directSafe ?? sourceSafe;
  const directDomain = isDirect ? extractDisplayDomain(directSafe) : null;
  const showSourceLink = Boolean(
    sourceSafe && bestUrl && bestUrl !== sourceSafe,
  );

  let primaryLabel = 'Open Deal';
  if (isDirect) {
    const cleanMerchant = (deal.merchant ?? '').trim();
    const isGeneric =
      !cleanMerchant ||
      cleanMerchant.length > 16 ||
      /^(community deal|pc game store|gamerpower|unknown|various|multiple)$/i.test(cleanMerchant);
    if (!isGeneric) {
      primaryLabel = `Open ${cleanMerchant}`;
    } else if (directDomain && directDomain !== 'cheapshark.com') {
      primaryLabel = 'Open Store';
    } else {
      primaryLabel = 'Open Store';
    }
  }

  return {
    bestUrl,
    sourceUrl: sourceSafe,
    isDirect,
    directDomain,
    showSourceLink,
    primaryLabel,
  };
}

export function sanitizeDisplayText(raw: string | null | undefined): string {
  if (!raw) return '';
  return DOMPurify.sanitize(raw, { ALLOWED_TAGS: [], ALLOWED_ATTR: [] }).trim();
}

export function formatRelativeTime(iso: string | null | undefined, nowMs = Date.now()): string {
  if (!iso) return 'never';
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return 'unknown';
  const diffSec = Math.floor((nowMs - ts) / 1000);
  if (diffSec < 45) return 'just now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 48) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  return `${days}d ago`;
}

export function formatRawTimestamp(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return '—';
  return d.toISOString().replace('T', ' ').slice(0, 16) + 'Z';
}

export function formatCountdown(cancelByIso: string, nowMs = Date.now()): {
  label: string;
  daysLeft: number;
  isUrgent3d: boolean;
  isUrgent7d: boolean;
  isOverdue: boolean;
} {
  const targetMs = Date.parse(cancelByIso);
  if (!Number.isFinite(targetMs)) {
    return { label: 'Invalid date', daysLeft: 999, isUrgent3d: false, isUrgent7d: false, isOverdue: false };
  }
  const diffMs = targetMs - nowMs;
  const daysLeft = Math.ceil(diffMs / 86_400_000);
  if (diffMs < 0) {
    return {
      label: `${Math.abs(Math.floor(diffMs / 86_400_000))}d overdue`,
      daysLeft,
      isUrgent3d: true,
      isUrgent7d: true,
      isOverdue: true,
    };
  }
  if (daysLeft === 0) {
    const hrs = Math.max(1, Math.ceil(diffMs / 3_600_000));
    return { label: `${hrs}h left`, daysLeft: 0, isUrgent3d: true, isUrgent7d: true, isOverdue: false };
  }
  if (daysLeft === 1) {
    return { label: '1d left', daysLeft: 1, isUrgent3d: true, isUrgent7d: true, isOverdue: false };
  }
  return {
    label: `${daysLeft}d left`,
    daysLeft,
    isUrgent3d: daysLeft <= 3,
    isUrgent7d: daysLeft <= 7,
    isOverdue: false,
  };
}

export const LANE_META: Record<
  DealLane,
  { label: string; color: string; bg: string; text: string }
> = {
  FREEBIE: { label: 'Freebie', color: 'var(--lane-freebie)', bg: 'var(--lane-freebie-bg)', text: 'var(--lane-freebie-text)' },
  BOGO: { label: 'BOGO', color: 'var(--lane-bogo)', bg: 'var(--lane-bogo-bg)', text: 'var(--lane-bogo-text)' },
  COUPON: { label: 'Coupon', color: 'var(--lane-coupon)', bg: 'var(--lane-coupon-bg)', text: 'var(--lane-coupon-text)' },
  TRIAL: { label: 'Trial', color: 'var(--lane-trial)', bg: 'var(--lane-trial-bg)', text: 'var(--lane-trial-text)' },
  OTHER: { label: 'Deal', color: 'var(--lane-other)', bg: 'var(--lane-other-bg)', text: 'var(--lane-other-text)' },
};

export const TRAP_META: Record<TrapFlag, { short: string; label: string; explain: string }> = {
  NEW_LINE_PORTIN: {
    short: 'New Line',
    label: 'New Line / Port-In',
    explain: 'Requires activating a new cellular line or switching carriers / porting a number.',
  },
  BILL_CREDITS: {
    short: 'Bill Credits',
    label: 'Bill Credits',
    explain: 'Discount is spread across 24–36 monthly carrier bill credits; leaving early forfeits them.',
  },
  TRADE_IN: {
    short: 'Trade-In',
    label: 'Trade-In Required',
    explain: 'Requires trading in an eligible device to receive the advertised price.',
  },
  YMMV: {
    short: 'YMMV',
    label: 'YMMV / Targeted',
    explain: 'Your mileage may vary — limited to select accounts, regions, or invite-only offers.',
  },
  IN_STORE_ONLY: {
    short: 'In-Store',
    label: 'In-Store / Pickup Only',
    explain: 'Cannot be shipped online; requires in-store visit, app pickup, or curbside.',
  },
  AUTO_RENEWS: {
    short: 'Auto-Renews',
    label: 'Auto-Renewing Trial',
    explain: 'Converts to a paid subscription unless cancelled before the trial deadline.',
  },
  MEMBERSHIP_REQUIRED: {
    short: 'Member Only',
    label: 'Membership Required',
    explain: 'Requires an active Prime, Walmart+, Costco, DashPass, or store membership.',
  },
  REBATE: {
    short: 'Rebate',
    label: 'Mail-In Rebate',
    explain: 'Final price includes a post-purchase rebate card that takes weeks to arrive.',
  },
  SHIPPING_ONLY: {
    short: 'Ship Only',
    label: 'Shipping-Only Promo',
    explain: 'Only waives shipping (often with a minimum order threshold) rather than discounting an item.',
  },
  EXPIRED: {
    short: 'Expired',
    label: 'Expired / OOS',
    explain: 'Marked expired, dead, or out of stock by the community.',
  },
};
