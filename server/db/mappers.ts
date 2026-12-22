import type {
  AppSettings,
  Deal,
  DealLane,
  DealSource,
  DealSubCategory,
  FeedCategoryHint,
  FeedConfig,
  FeedStatus,
  FeedType,
  LinkStatus,
  PromoConfidence,
  QualityMode,
  TrackedTrial,
  TrapFlag,
  TrialKind,
  TrialStatus,
  WatchRule,
  WatchRuleMode,
} from '../../shared/types.js';
import {
  DEFAULT_APP_SETTINGS,
  DEFAULT_JUNK_BLOCKLIST,
  JUNK_BLOCKLIST_VERSION,
  LINK_STATUSES,
  QUALITY_MODES,
  TRAP_FLAGS,
} from '../../shared/types.js';

export interface DealRow {
  id: string;
  dedupe_key: string;
  canonical_url: string;
  direct_url?: string | null;
  source_url?: string | null;
  link_status?: string | null;
  link_resolved_at?: string | null;
  merchant: string;
  clean_title: string;
  raw_title: string;
  sanitized_summary: string;
  lane: string;
  sub_category: string;
  sale_price: number | null;
  orig_price: number | null;
  discount_pct: number | null;
  value_label: string;
  promo_code: string | null;
  promo_code_confidence: string;
  trap_flags_json: string;
  has_hard_trap: number;
  rule_score: number;
  ai_score: number | null;
  ai_summary: string | null;
  final_score: number;
  community_score?: number | null;
  seen_count: number;
  heat_score: number;
  first_seen_at: string;
  last_seen_at: string;
  expires_at: string | null;
  is_expired: number;
  is_saved: number;
  is_dismissed: number;
}

export interface DealSourceRow {
  id: string;
  deal_id: string;
  feed_id: string;
  feed_name: string;
  source_url: string;
  source_title: string;
  published_at: string;
}

export interface FeedRow {
  id: string;
  name: string;
  url: string;
  category_hint: string;
  feed_type?: string;
  enabled: number;
  poll_interval_min: number;
  etag: string | null;
  last_modified: string | null;
  last_ok_at: string | null;
  last_error: string | null;
  status: string;
  consecutive_failures: number;
  next_retry_at: string | null;
  last_item_count: number;
}

export interface TrialRow {
  id: string;
  deal_id: string | null;
  title: string;
  merchant: string;
  kind: string;
  started_at: string;
  cancel_by_at: string;
  renewal_cost: number | null;
  notes: string;
  status: string;
}

export interface WatchRuleRow {
  id: string;
  keyword: string;
  mode: string;
  notify: number;
  min_score: number;
}

const VALID_TRAPS = new Set<string>(TRAP_FLAGS);

export function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function toBool(value: unknown): boolean {
  return value === 1 || value === true;
}

export function fromBool(value: boolean): 0 | 1 {
  return value ? 1 : 0;
}

function parseTrapFlags(raw: string): TrapFlag[] {
  const parsed = safeJsonParse<unknown>(raw, []);
  if (!Array.isArray(parsed)) return [];
  return parsed.filter((item): item is TrapFlag => typeof item === 'string' && VALID_TRAPS.has(item));
}

const VALID_LINK_STATUSES = new Set<string>(LINK_STATUSES);

export function mapDealRow(row: DealRow): Deal {
  const linkStatus: LinkStatus =
    typeof row.link_status === 'string' && VALID_LINK_STATUSES.has(row.link_status)
      ? (row.link_status as LinkStatus)
      : 'UNKNOWN';
  return {
    id: row.id,
    dedupeKey: row.dedupe_key,
    canonicalUrl: row.canonical_url,
    directUrl: row.direct_url ?? null,
    sourceUrl: row.source_url ?? row.canonical_url,
    linkStatus,
    linkResolvedAt: row.link_resolved_at ?? null,
    merchant: row.merchant,
    cleanTitle: row.clean_title,
    rawTitle: row.raw_title,
    sanitizedSummary: row.sanitized_summary,
    lane: row.lane as DealLane,
    subCategory: row.sub_category as DealSubCategory,
    salePrice: row.sale_price,
    origPrice: row.orig_price,
    discountPct: row.discount_pct,
    valueLabel: row.value_label,
    promoCode: row.promo_code,
    promoCodeConfidence: row.promo_code_confidence as PromoConfidence,
    trapFlags: parseTrapFlags(row.trap_flags_json),
    hasHardTrap: toBool(row.has_hard_trap),
    ruleScore: row.rule_score,
    aiScore: row.ai_score,
    aiSummary: row.ai_summary,
    finalScore: row.final_score,
    communityScore:
      typeof row.community_score === 'number' && Number.isFinite(row.community_score)
        ? row.community_score
        : null,
    seenCount: row.seen_count,
    heatScore: row.heat_score,
    firstSeenAt: row.first_seen_at,
    lastSeenAt: row.last_seen_at,
    expiresAt: row.expires_at,
    isExpired: toBool(row.is_expired),
    isSaved: toBool(row.is_saved),
    isDismissed: toBool(row.is_dismissed),
  };
}

export function mapDealSourceRow(row: DealSourceRow): DealSource {
  return {
    id: row.id,
    dealId: row.deal_id,
    feedId: row.feed_id,
    feedName: row.feed_name,
    sourceUrl: row.source_url,
    sourceTitle: row.source_title,
    publishedAt: row.published_at,
  };
}

export function mapFeedRow(row: FeedRow): FeedConfig {
  const rawType = row.feed_type;
  const feedType: FeedType =
    rawType === 'JSON_GAMERPOWER' ||
    rawType === 'JSON_CHEAPSHARK' ||
    rawType === 'JSON_STEAM_SPECIALS' ||
    rawType === 'JSON_EPIC'
      ? rawType
      : 'RSS';
  return {
    id: row.id,
    name: row.name,
    url: row.url,
    categoryHint: row.category_hint as FeedCategoryHint,
    feedType,
    enabled: toBool(row.enabled),
    pollIntervalMin: row.poll_interval_min,
    etag: row.etag,
    lastModified: row.last_modified,
    lastOkAt: row.last_ok_at,
    lastError: row.last_error,
    status: row.status as FeedStatus,
    consecutiveFailures: row.consecutive_failures,
    nextRetryAt: row.next_retry_at,
    lastItemCount: row.last_item_count,
  };
}

export function mapTrialRow(row: TrialRow): TrackedTrial {
  return {
    id: row.id,
    dealId: row.deal_id,
    title: row.title,
    merchant: row.merchant,
    kind: row.kind as TrialKind,
    startedAt: row.started_at,
    cancelByAt: row.cancel_by_at,
    renewalCost: row.renewal_cost,
    notes: row.notes,
    status: row.status as TrialStatus,
  };
}

export function mapWatchRuleRow(row: WatchRuleRow): WatchRule {
  return {
    id: row.id,
    keyword: row.keyword,
    mode: row.mode as WatchRuleMode,
    notify: toBool(row.notify),
    minScore: row.min_score,
  };
}

export function computeWatchAdjustedScore(
  deal: {
    ruleScore: number;
    aiScore: number | null;
    cleanTitle: string;
    merchant: string;
    sanitizedSummary: string;
  },
  rules: WatchRule[],
): { finalScore: number; isHardMuted: boolean } {
  const haystack = `${deal.cleanTitle} ${deal.merchant} ${deal.sanitizedSummary}`.toLowerCase();
  const base =
    deal.aiScore === null ? deal.ruleScore : deal.ruleScore * 0.65 + deal.aiScore * 0.35;

  let boost = 0;
  let isHardMuted = false;

  for (const rule of rules) {
    const kw = rule.keyword.trim().toLowerCase();
    if (!kw || !haystack.includes(kw)) continue;
    if (rule.mode === 'HARD_MUTE') {
      isHardMuted = true;
    } else if (rule.mode === 'BOOST') {
      boost = Math.min(2.0, boost + 1.0);
    }
  }

  const finalScore = Math.max(0, Math.min(10, Number((base + boost).toFixed(1))));
  return { finalScore, isHardMuted };
}

export function normalizeAppSettings(saved: Partial<AppSettings>): AppSettings {
  const qualityMode: QualityMode =
    typeof saved.qualityMode === 'string' &&
    (QUALITY_MODES as readonly string[]).includes(saved.qualityMode)
      ? (saved.qualityMode as QualityMode)
      : DEFAULT_APP_SETTINGS.qualityMode;

  let junkBlocklist: string[];
  if (Array.isArray(saved.junkBlocklist)) {
    if ((saved.junkBlocklistVersion ?? 1) < JUNK_BLOCKLIST_VERSION) {
      const seen = new Set(saved.junkBlocklist.map((k) => k.trim().toLowerCase()));
      junkBlocklist = [...saved.junkBlocklist];
      for (const term of DEFAULT_JUNK_BLOCKLIST) {
        if (!seen.has(term.toLowerCase())) {
          junkBlocklist.push(term);
          seen.add(term.toLowerCase());
        }
      }
    } else {
      junkBlocklist = [...saved.junkBlocklist];
    }
  } else {
    junkBlocklist = [...DEFAULT_APP_SETTINGS.junkBlocklist];
  }

  return {
    ...DEFAULT_APP_SETTINGS,
    ...saved,
    hideTraps: { ...DEFAULT_APP_SETTINGS.hideTraps, ...(saved.hideTraps ?? {}) },
    qualityMode,
    minScore:
      typeof saved.minScore === 'number' && Number.isFinite(saved.minScore)
        ? saved.minScore
        : DEFAULT_APP_SETTINGS.minScore,
    minCommunityThumbs:
      typeof saved.minCommunityThumbs === 'number' && Number.isFinite(saved.minCommunityThumbs)
        ? Math.max(0, Math.round(saved.minCommunityThumbs))
        : DEFAULT_APP_SETTINGS.minCommunityThumbs,
    includeGameExtras: Boolean(saved.includeGameExtras ?? DEFAULT_APP_SETTINGS.includeGameExtras),
    junkBlocklist,
    junkBlocklistVersion: JUNK_BLOCKLIST_VERSION,
    trinketBlocklist: Array.isArray(saved.trinketBlocklist)
      ? [...saved.trinketBlocklist]
      : [...DEFAULT_APP_SETTINGS.trinketBlocklist],
  };
}
