export const DEAL_LANES = ['FREEBIE', 'BOGO', 'COUPON', 'TRIAL', 'OTHER'] as const;
export type DealLane = (typeof DEAL_LANES)[number];

export const DEAL_SUB_CATEGORIES = [
  'DIGITAL',
  'PHYSICAL',
  'FOOD',
  'RETAIL',
  'CREDIT',
  'GEAR_TECH',
  'GENERAL',
] as const;
export type DealSubCategory = (typeof DEAL_SUB_CATEGORIES)[number];

export const PROMO_CONFIDENCES = ['HIGH', 'MED', 'NONE'] as const;
export type PromoConfidence = (typeof PROMO_CONFIDENCES)[number];

export const LINK_STATUSES = [
  'UNKNOWN',
  'DIRECT',
  'REDIRECT_PENDING',
  'SOURCE_ONLY',
  'RESOLVE_FAILED',
] as const;
export type LinkStatus = (typeof LINK_STATUSES)[number];

export const TRAP_FLAGS = [
  'NEW_LINE_PORTIN',
  'BILL_CREDITS',
  'TRADE_IN',
  'YMMV',
  'IN_STORE_ONLY',
  'AUTO_RENEWS',
  'MEMBERSHIP_REQUIRED',
  'REBATE',
  'SHIPPING_ONLY',
  'EXPIRED',
] as const;
export type TrapFlag = (typeof TRAP_FLAGS)[number];

export const HARD_TRAP_FLAGS: readonly TrapFlag[] = [
  'NEW_LINE_PORTIN',
  'BILL_CREDITS',
  'EXPIRED',
];

export const FEED_STATUSES = ['OK', 'BACKOFF', 'ERROR', 'DISABLED'] as const;
export type FeedStatus = (typeof FEED_STATUSES)[number];

export const FEED_TYPES = [
  'RSS',
  'JSON_GAMERPOWER',
  'JSON_CHEAPSHARK',
  'JSON_STEAM_SPECIALS',
  'JSON_EPIC',
] as const;
export type FeedType = (typeof FEED_TYPES)[number];

export const FEED_CATEGORY_HINTS = [
  'ALL',
  'FREEBIE',
  'BOGO',
  'COUPON',
  'TRIAL',
  'GEAR',
  'TECH',
] as const;
export type FeedCategoryHint = (typeof FEED_CATEGORY_HINTS)[number];

export const QUALITY_MODES = ['WOW', 'STRICT', 'ALL'] as const;
export type QualityMode = (typeof QUALITY_MODES)[number];

export const JUNK_BLOCKLIST_VERSION = 2;

export const DEFAULT_JUNK_BLOCKLIST: readonly string[] = [
  'crackers',
  'chips',
  'pringles',
  'cereal',
  'toothpaste',
  'deodorant',
  'lotion',
  'diapers',
  'leggings',
  'makeup',
  'mascara',
  'perfume',
  'greeting card',
  'photo card',
  'acrylic paint',
  'action figure',
  'plush',
  'sweatshirt',
  'socks',
  'polo shirt',
  'shoe rack',
  'crate mat',
  'baby',
  'toddler',
  'kids',
  'disney',
  'barbie',
  'pokemon card',
  'coloring book',
  'paper towels',
  'laundry detergent',
  'cat litter',
  'body wash',
  'shampoo',
  'conditioner',
  'soap',
  'essential oil',
  'aromatherapy',
  'candle',
  'candles',
  'cranberry',
  'sauce',
  'holiday gift set',
  'inflatable',
  'christmas decoration',
  'tape measure',
];

export const DEFAULT_TRINKET_BLOCKLIST: readonly string[] = [
  'ca compliant',
  '10rd',
  'thin blue line',
  'patch',
  'sticker',
  'keychain',
  'ammo box',
  'cleaning patch',
  'colored selector',
];

export const TRIAL_KINDS = ['TRIAL', 'CREDIT_PROMO', 'REBATE'] as const;
export type TrialKind = (typeof TRIAL_KINDS)[number];

export const TRIAL_STATUSES = ['ACTIVE', 'CANCELLED', 'CLAIMED'] as const;
export type TrialStatus = (typeof TRIAL_STATUSES)[number];

export const WATCH_RULE_MODES = ['BOOST', 'HARD_MUTE'] as const;
export type WatchRuleMode = (typeof WATCH_RULE_MODES)[number];

export const DEAL_SORTS = ['hot', 'score', 'newest', 'expiring'] as const;
export type DealSort = (typeof DEAL_SORTS)[number];

export const THEME_MODES = ['dark', 'light'] as const;
export type ThemeMode = (typeof THEME_MODES)[number];

export const AI_PROVIDERS = ['OFF', 'OLLAMA', 'GEMINI'] as const;
export type AiProvider = (typeof AI_PROVIDERS)[number];

export const WEBHOOK_TYPES = ['OFF', 'NTFY', 'DISCORD'] as const;
export type WebhookType = (typeof WEBHOOK_TYPES)[number];

export type HideTrapsConfig = Record<TrapFlag, boolean>;

export const DEFAULT_HIDE_TRAPS: HideTrapsConfig = {
  NEW_LINE_PORTIN: true,
  BILL_CREDITS: true,
  TRADE_IN: false,
  YMMV: false,
  IN_STORE_ONLY: false,
  AUTO_RENEWS: false,
  MEMBERSHIP_REQUIRED: false,
  REBATE: false,
  SHIPPING_ONLY: true,
  EXPIRED: true,
};

export interface DealSource {
  id: string;
  dealId: string;
  feedId: string;
  feedName: string;
  sourceUrl: string;
  sourceTitle: string;
  publishedAt: string;
}

export interface Deal {
  id: string;
  dedupeKey: string;
  canonicalUrl: string;
  directUrl: string | null;
  sourceUrl: string | null;
  linkStatus: LinkStatus;
  linkResolvedAt: string | null;
  merchant: string;
  cleanTitle: string;
  rawTitle: string;
  sanitizedSummary: string;
  lane: DealLane;
  subCategory: DealSubCategory;
  salePrice: number | null;
  origPrice: number | null;
  discountPct: number | null;
  valueLabel: string;
  promoCode: string | null;
  promoCodeConfidence: PromoConfidence;
  trapFlags: TrapFlag[];
  hasHardTrap: boolean;
  ruleScore: number;
  aiScore: number | null;
  aiSummary: string | null;
  finalScore: number;
  communityScore: number | null;
  seenCount: number;
  heatScore: number;
  firstSeenAt: string;
  lastSeenAt: string;
  expiresAt: string | null;
  isExpired: boolean;
  isSaved: boolean;
  isDismissed: boolean;
}

export interface DealWithSources extends Deal {
  sources: DealSource[];
}

export interface DealUpsertInput {
  id?: string;
  dedupeKey: string;
  canonicalUrl: string;
  directUrl?: string | null;
  sourceUrl?: string | null;
  linkStatus?: LinkStatus;
  linkResolvedAt?: string | null;
  merchant: string;
  cleanTitle: string;
  rawTitle: string;
  sanitizedSummary: string;
  lane: DealLane;
  subCategory: DealSubCategory;
  salePrice: number | null;
  origPrice: number | null;
  discountPct: number | null;
  valueLabel: string;
  promoCode: string | null;
  promoCodeConfidence: PromoConfidence;
  trapFlags: TrapFlag[];
  hasHardTrap: boolean;
  ruleScore: number;
  aiScore?: number | null;
  aiSummary?: string | null;
  finalScore: number;
  communityScore?: number | null;
  seenCount: number;
  heatScore: number;
  firstSeenAt: string;
  lastSeenAt: string;
  expiresAt: string | null;
  isExpired: boolean;
  isSaved?: boolean;
  isDismissed?: boolean;
  sources?: Omit<DealSource, 'dealId'>[];
}

export interface FeedConfig {
  id: string;
  name: string;
  url: string;
  categoryHint: FeedCategoryHint;
  feedType: FeedType;
  enabled: boolean;
  pollIntervalMin: number;
  etag: string | null;
  lastModified: string | null;
  lastOkAt: string | null;
  lastError: string | null;
  status: FeedStatus;
  consecutiveFailures: number;
  nextRetryAt: string | null;
  lastItemCount: number;
}

export interface TrackedTrial {
  id: string;
  dealId: string | null;
  title: string;
  merchant: string;
  kind: TrialKind;
  startedAt: string;
  cancelByAt: string;
  renewalCost: number | null;
  notes: string;
  status: TrialStatus;
}

export interface WatchRule {
  id: string;
  keyword: string;
  mode: WatchRuleMode;
  notify: boolean;
  minScore: number;
}

export interface AppSettings {
  hideTraps: HideTrapsConfig;
  defaultSort: DealSort;
  theme: ThemeMode;
  pollEnabled: boolean;
  qualityMode: QualityMode;
  minScore: number;
  minCommunityThumbs: number;
  includeGameExtras: boolean;
  junkBlocklist: string[];
  junkBlocklistVersion?: number;
  trinketBlocklist: string[];
  webhookType: WebhookType;
  webhookUrl: string;
  webhookMinScore: number;
  webhookLanes: DealLane[];
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  hideTraps: { ...DEFAULT_HIDE_TRAPS },
  defaultSort: 'hot',
  theme: 'dark',
  pollEnabled: false,
  qualityMode: 'STRICT',
  minScore: 6.0,
  minCommunityThumbs: 25,
  includeGameExtras: false,
  junkBlocklist: [...DEFAULT_JUNK_BLOCKLIST],
  junkBlocklistVersion: JUNK_BLOCKLIST_VERSION,
  trinketBlocklist: [...DEFAULT_TRINKET_BLOCKLIST],
  webhookType: 'OFF',
  webhookUrl: '',
  webhookMinScore: 7.5,
  webhookLanes: ['FREEBIE', 'BOGO', 'COUPON', 'TRIAL'],
};

export interface AiStatus {
  provider: AiProvider;
  configured: boolean;
  model: string | null;
}

export interface DealQueryFilter {
  lane?: DealLane;
  subCategory?: DealSubCategory;
  sort?: DealSort;
  q?: string;
  savedOnly?: boolean;
  includeDismissed?: boolean;
  hideTraps?: Partial<HideTrapsConfig>;
  minScore?: number;
  minCommunityThumbs?: number;
  qualityMode?: QualityMode;
  limit?: number;
  offset?: number;
}

export type LaneCounts = Record<'ALL' | DealLane, number>;

export interface SyncSummary {
  syncedAt: string;
  feedsChecked: number;
  added: number;
  merged: number;
  errors: number;
  aiEnriched: number;
  alertsSent: number;
}

export interface BackupPayload {
  version: 1;
  exportedAt: string;
  savedDeals: DealWithSources[];
  trackedTrials: TrackedTrial[];
  feedConfigs: FeedConfig[];
  watchRules: WatchRule[];
  settings?: Omit<
    AppSettings,
    | 'webhookUrl'
    | 'qualityMode'
    | 'minScore'
    | 'minCommunityThumbs'
    | 'includeGameExtras'
    | 'junkBlocklist'
    | 'junkBlocklistVersion'
    | 'trinketBlocklist'
  > & {
    webhookUrl?: string;
    qualityMode?: QualityMode;
    minScore?: number;
    minCommunityThumbs?: number;
    includeGameExtras?: boolean;
    junkBlocklist?: string[];
    junkBlocklistVersion?: number;
    trinketBlocklist?: string[];
  };
}
