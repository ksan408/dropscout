import { z } from 'zod';
import {
  AI_PROVIDERS,
  DEAL_LANES,
  DEAL_SORTS,
  DEAL_SUB_CATEGORIES,
  FEED_CATEGORY_HINTS,
  FEED_STATUSES,
  FEED_TYPES,
  LINK_STATUSES,
  PROMO_CONFIDENCES,
  QUALITY_MODES,
  THEME_MODES,
  TRAP_FLAGS,
  TRIAL_KINDS,
  TRIAL_STATUSES,
  WATCH_RULE_MODES,
  WEBHOOK_TYPES,
} from './types.js';

export function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export const HttpUrlSchema = z
  .string()
  .trim()
  .min(1)
  .max(2048)
  .refine(isSafeHttpUrl, { message: 'URL must use http: or https: protocol' });

export const DealLaneSchema = z.enum(DEAL_LANES);
export const DealSubCategorySchema = z.enum(DEAL_SUB_CATEGORIES);
export const PromoConfidenceSchema = z.enum(PROMO_CONFIDENCES);
export const LinkStatusSchema = z.enum(LINK_STATUSES);
export const TrapFlagSchema = z.enum(TRAP_FLAGS);
export const FeedStatusSchema = z.enum(FEED_STATUSES);
export const FeedTypeSchema = z.enum(FEED_TYPES);
export const FeedCategoryHintSchema = z.enum(FEED_CATEGORY_HINTS);
export const QualityModeSchema = z.enum(QUALITY_MODES);
export const TrialKindSchema = z.enum(TRIAL_KINDS);
export const TrialStatusSchema = z.enum(TRIAL_STATUSES);
export const WatchRuleModeSchema = z.enum(WATCH_RULE_MODES);
export const DealSortSchema = z.enum(DEAL_SORTS);
export const ThemeModeSchema = z.enum(THEME_MODES);
export const AiProviderSchema = z.enum(AI_PROVIDERS);
export const WebhookTypeSchema = z.enum(WEBHOOK_TYPES);

export const HideTrapsConfigSchema = z.object({
  NEW_LINE_PORTIN: z.boolean(),
  BILL_CREDITS: z.boolean(),
  TRADE_IN: z.boolean(),
  YMMV: z.boolean(),
  IN_STORE_ONLY: z.boolean(),
  AUTO_RENEWS: z.boolean(),
  MEMBERSHIP_REQUIRED: z.boolean(),
  REBATE: z.boolean(),
  SHIPPING_ONLY: z.boolean().default(true),
  EXPIRED: z.boolean(),
});

const QueryBoolSchema = z
  .union([z.boolean(), z.enum(['true', 'false', '1', '0'])])
  .transform((value) => value === true || value === 'true' || value === '1');

export const DealQuerySchema = z.object({
  lane: DealLaneSchema.optional(),
  subCategory: DealSubCategorySchema.optional(),
  sort: DealSortSchema.default('hot'),
  q: z.string().trim().max(200).optional(),
  savedOnly: QueryBoolSchema.optional(),
  includeDismissed: QueryBoolSchema.optional(),
  hideTraps: z.string().max(400).optional(),
  minScore: z.coerce.number().min(0).max(10).optional(),
  minCommunityThumbs: z.coerce.number().int().min(0).max(500).optional(),
  qualityMode: QualityModeSchema.optional(),
  limit: z.coerce.number().int().min(1).max(200).default(60),
  offset: z.coerce.number().int().min(0).max(5000).default(0),
});

export const DealPatchSchema = z
  .object({
    isSaved: z.boolean().optional(),
    isDismissed: z.boolean().optional(),
  })
  .refine((v) => v.isSaved !== undefined || v.isDismissed !== undefined, {
    message: 'At least one field (isSaved or isDismissed) is required',
  });

export const FeedCreateSchema = z.object({
  name: z.string().trim().min(1).max(80),
  url: HttpUrlSchema,
  categoryHint: FeedCategoryHintSchema.default('ALL'),
  feedType: FeedTypeSchema.default('RSS'),
  pollIntervalMin: z.coerce.number().int().min(5).max(1440).default(30),
  enabled: z.boolean().default(true),
});

export const FeedPatchSchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    url: HttpUrlSchema.optional(),
    categoryHint: FeedCategoryHintSchema.optional(),
    feedType: FeedTypeSchema.optional(),
    pollIntervalMin: z.coerce.number().int().min(5).max(1440).optional(),
    enabled: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, {
    message: 'Provide at least one feed field to update',
  });

export const TrialCreateSchema = z.object({
  dealId: z.string().trim().min(1).max(120).nullable().optional(),
  title: z.string().trim().min(1).max(140),
  merchant: z.string().trim().min(1).max(80),
  kind: TrialKindSchema.default('TRIAL'),
  startedAt: z.string().trim().min(1).max(40),
  cancelByAt: z.string().trim().min(1).max(40),
  renewalCost: z.number().finite().nonnegative().max(10000).nullable().optional(),
  notes: z.string().trim().max(500).default(''),
});

export const TrialPatchSchema = z
  .object({
    title: z.string().trim().min(1).max(140).optional(),
    merchant: z.string().trim().min(1).max(80).optional(),
    kind: TrialKindSchema.optional(),
    startedAt: z.string().trim().min(1).max(40).optional(),
    cancelByAt: z.string().trim().min(1).max(40).optional(),
    renewalCost: z.number().finite().nonnegative().max(10000).nullable().optional(),
    notes: z.string().trim().max(500).optional(),
    status: TrialStatusSchema.optional(),
  })
  .refine((v) => Object.keys(v).length > 0, {
    message: 'Provide at least one trial field to update',
  });

export const WatchRuleCreateSchema = z.object({
  keyword: z.string().trim().min(1).max(60),
  mode: WatchRuleModeSchema.default('BOOST'),
  notify: z.boolean().default(false),
  minScore: z.coerce.number().min(0).max(10).default(7.0),
});

export const WatchRulePatchSchema = z
  .object({
    keyword: z.string().trim().min(1).max(60).optional(),
    mode: WatchRuleModeSchema.optional(),
    notify: z.boolean().optional(),
    minScore: z.coerce.number().min(0).max(10).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, {
    message: 'Provide at least one watch rule field to update',
  });

const WebhookUrlSchema = z
  .string()
  .trim()
  .max(2048)
  .refine((value) => value === '' || isSafeHttpUrl(value), {
    message: 'Webhook URL must be empty or use http:/https:',
  });

export const AppSettingsSchema = z.object({
  hideTraps: HideTrapsConfigSchema,
  defaultSort: DealSortSchema,
  theme: ThemeModeSchema,
  pollEnabled: z.boolean(),
  qualityMode: QualityModeSchema,
  minScore: z.number().min(0).max(10),
  minCommunityThumbs: z.number().int().min(0).max(500),
  includeGameExtras: z.boolean(),
  junkBlocklist: z.array(z.string().trim().min(1).max(60)).max(200),
  junkBlocklistVersion: z.number().int().min(1).max(100).optional(),
  trinketBlocklist: z.array(z.string().trim().min(1).max(60)).max(100),
  webhookType: WebhookTypeSchema,
  webhookUrl: WebhookUrlSchema,
  webhookMinScore: z.number().min(0).max(10),
  webhookLanes: z.array(DealLaneSchema).max(5),
});

export const AppSettingsPatchSchema = AppSettingsSchema.partial().refine(
  (v) => Object.keys(v).length > 0,
  { message: 'Provide at least one setting to update' },
);

const DealSourceSchema = z.object({
  id: z.string().min(1).max(120),
  dealId: z.string().min(1).max(120),
  feedId: z.string().min(1).max(120),
  feedName: z.string().min(1).max(120),
  sourceUrl: HttpUrlSchema,
  sourceTitle: z.string().min(1).max(400),
  publishedAt: z.string().min(1).max(40),
});

const DealWithSourcesSchema = z.object({
  id: z.string().min(1).max(120),
  dedupeKey: z.string().min(1).max(300),
  canonicalUrl: HttpUrlSchema,
  directUrl: HttpUrlSchema.nullable().optional().transform((v) => v ?? null),
  sourceUrl: HttpUrlSchema.nullable().optional().transform((v) => v ?? null),
  linkStatus: LinkStatusSchema.optional().default('UNKNOWN'),
  linkResolvedAt: z.string().max(40).nullable().optional().transform((v) => v ?? null),
  merchant: z.string().min(1).max(100),
  cleanTitle: z.string().min(1).max(300),
  rawTitle: z.string().min(1).max(400),
  sanitizedSummary: z.string().max(2000),
  lane: DealLaneSchema,
  subCategory: DealSubCategorySchema,
  salePrice: z.number().finite().nonnegative().nullable(),
  origPrice: z.number().finite().nonnegative().nullable(),
  discountPct: z.number().finite().min(0).max(100).nullable(),
  valueLabel: z.string().max(120),
  promoCode: z.string().max(40).nullable(),
  promoCodeConfidence: PromoConfidenceSchema,
  trapFlags: z.array(TrapFlagSchema),
  hasHardTrap: z.boolean(),
  ruleScore: z.number().min(0).max(10),
  aiScore: z.number().min(0).max(10).nullable(),
  aiSummary: z.string().max(400).nullable(),
  finalScore: z.number().min(0).max(10),
  communityScore: z.number().int().min(-10000).max(100000).nullable().optional().transform((v) => v ?? null),
  seenCount: z.number().int().min(1),
  heatScore: z.number().finite().min(0),
  firstSeenAt: z.string().min(1).max(40),
  lastSeenAt: z.string().min(1).max(40),
  expiresAt: z.string().max(40).nullable(),
  isExpired: z.boolean(),
  isSaved: z.boolean(),
  isDismissed: z.boolean(),
  sources: z.array(DealSourceSchema),
});

export const BackupPayloadSchema = z.object({
  version: z.literal(1),
  exportedAt: z.string().min(1).max(40),
  savedDeals: z.array(DealWithSourcesSchema).max(1000).default([]),
  trackedTrials: z
    .array(
      TrialCreateSchema.extend({
        id: z.string().min(1).max(120),
        status: TrialStatusSchema,
        renewalCost: z.number().finite().nonnegative().max(10000).nullable(),
        dealId: z.string().max(120).nullable(),
      }),
    )
    .max(500)
    .default([]),
  feedConfigs: z
    .array(
      FeedCreateSchema.extend({
        id: z.string().min(1).max(120),
        feedType: FeedTypeSchema.default('RSS'),
        etag: z.string().max(300).nullable().optional().transform((v) => v ?? null),
        lastModified: z.string().max(200).nullable().optional().transform((v) => v ?? null),
        lastOkAt: z.string().max(40).nullable().optional().transform((v) => v ?? null),
        lastError: z.string().max(500).nullable().optional().transform((v) => v ?? null),
        status: FeedStatusSchema.default('OK'),
        consecutiveFailures: z.number().int().min(0).default(0),
        nextRetryAt: z.string().max(40).nullable().optional().transform((v) => v ?? null),
        lastItemCount: z.number().int().min(0).default(0),
      }),
    )
    .max(200)
    .default([]),
  watchRules: z
    .array(
      WatchRuleCreateSchema.extend({
        id: z.string().min(1).max(120),
      }),
    )
    .max(500)
    .default([]),
  settings: AppSettingsSchema.omit({ webhookUrl: true })
    .extend({
      webhookUrl: WebhookUrlSchema.optional(),
      qualityMode: QualityModeSchema.optional(),
      minScore: z.number().min(0).max(10).optional(),
      minCommunityThumbs: z.number().int().min(0).max(500).optional(),
      includeGameExtras: z.boolean().optional(),
      junkBlocklist: z.array(z.string().trim().min(1).max(60)).max(200).optional(),
      junkBlocklistVersion: z.number().int().min(1).max(100).optional(),
      trinketBlocklist: z.array(z.string().trim().min(1).max(60)).max(100).optional(),
    })
    .optional(),
});

export const AiEnrichmentItemSchema = z.object({
  id: z.string().min(1),
  aiScore: z.number().min(0).max(10),
  aiSummary: z.string().trim().min(1).max(240),
  extraTraps: z.array(TrapFlagSchema).default([]),
});

export const AiEnrichmentBatchSchema = z.object({
  items: z.array(AiEnrichmentItemSchema).max(30),
});

export function isValidCheapSharkDealId(raw: string): boolean {
  if (!/^[A-Za-z0-9%+/=_-]{4,120}$/.test(raw)) return false;
  try {
    const decoded = decodeURIComponent(raw);
    return /^[A-Za-z0-9+/=_-]{4,120}$/.test(decoded);
  } catch {
    return false;
  }
}

export const CheapSharkIngestItemSchema = z.object({
  title: z.string().trim().min(1).max(200),
  dealID: z
    .string()
    .trim()
    .refine(isValidCheapSharkDealId, { message: 'Invalid CheapShark dealID format' }),
  storeID: z.string().trim().min(1).max(16).default('1'),
  salePrice: z.union([z.string().max(24), z.number().finite().nonnegative()]),
  normalPrice: z.union([z.string().max(24), z.number().finite().nonnegative()]),
  savings: z.union([z.string().max(24), z.number().finite().min(0).max(100)]),
  isOnSale: z.union([z.string().max(4), z.number()]).optional(),
  metacriticScore: z.union([z.string().max(12), z.number()]).optional(),
  steamRatingPercent: z.union([z.string().max(12), z.number()]).optional(),
  steamRatingText: z.string().max(80).nullable().optional(),
  steamRatingCount: z.union([z.string().max(16), z.number()]).optional(),
  lastChange: z.union([z.string().max(24), z.number()]).optional(),
  url: HttpUrlSchema.optional(),
});

export const CheapSharkIngestBodySchema = z.object({
  feedId: z.string().trim().min(1).max(120).optional(),
  deals: z.array(CheapSharkIngestItemSchema).max(40),
});
