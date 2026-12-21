import type {
  AppSettings,
  BackupPayload,
  Deal,
  DealLane,
  DealQueryFilter,
  DealSource,
  DealUpsertInput,
  DealWithSources,
  FeedConfig,
  LaneCounts,
  LinkStatus,
  TrackedTrial,
  TrialStatus,
  WatchRule,
} from '../../shared/types.js';

export interface DealListResult {
  deals: DealWithSources[];
  total: number;
  countsByLane: LaneCounts;
}

export interface CreateFeedInput {
  id?: string;
  name: string;
  url: string;
  categoryHint: FeedConfig['categoryHint'];
  feedType?: FeedConfig['feedType'];
  pollIntervalMin: number;
  enabled: boolean;
}

export interface CreateTrialInput {
  id?: string;
  dealId?: string | null;
  title: string;
  merchant: string;
  kind: TrackedTrial['kind'];
  startedAt: string;
  cancelByAt: string;
  renewalCost?: number | null;
  notes?: string;
  status?: TrialStatus;
}

export interface CreateWatchRuleInput {
  id?: string;
  keyword: string;
  mode: WatchRule['mode'];
  notify: boolean;
  minScore: number;
}

export interface DealRepository {
  listDeals(filter?: DealQueryFilter): Promise<DealListResult>;
  getDealById(id: string): Promise<DealWithSources | null>;
  getDealByDedupeKey(dedupeKey: string): Promise<DealWithSources | null>;
  findRecentDeals(sinceIso: string): Promise<DealWithSources[]>;
  upsertDeal(input: DealUpsertInput): Promise<DealWithSources>;
  addDealSource(source: DealSource): Promise<void>;
  updateDealFlags(
    id: string,
    patch: { isSaved?: boolean; isDismissed?: boolean },
  ): Promise<DealWithSources | null>;
  updateDealLink(
    id: string,
    patch: { directUrl: string | null; linkStatus: LinkStatus; linkResolvedAt: string | null },
  ): Promise<DealWithSources | null>;
  updateDealAi(
    id: string,
    ai: { aiScore: number; aiSummary: string; trapFlags?: Deal['trapFlags']; hasHardTrap?: boolean },
  ): Promise<DealWithSources | null>;
  recomputeWatchScores(): Promise<number>;
  getCountsByLane(includeDismissed?: boolean): Promise<LaneCounts>;

  listFeeds(): Promise<FeedConfig[]>;
  getFeedById(id: string): Promise<FeedConfig | null>;
  createFeed(input: CreateFeedInput): Promise<FeedConfig>;
  updateFeed(id: string, patch: Partial<Omit<FeedConfig, 'id'>>): Promise<FeedConfig | null>;
  upsertFeed(feed: Partial<FeedConfig> & Pick<FeedConfig, 'id' | 'name' | 'url'>): Promise<FeedConfig>;
  deleteFeed(id: string): Promise<boolean>;

  listTrials(status?: TrialStatus): Promise<TrackedTrial[]>;
  getTrialById(id: string): Promise<TrackedTrial | null>;
  createTrial(input: CreateTrialInput): Promise<TrackedTrial>;
  updateTrial(id: string, patch: Partial<Omit<TrackedTrial, 'id'>>): Promise<TrackedTrial | null>;
  upsertTrial(trial: TrackedTrial): Promise<TrackedTrial>;
  deleteTrial(id: string): Promise<boolean>;
  countExpiringTrials(withinDays?: number): Promise<number>;

  listWatchRules(): Promise<WatchRule[]>;
  getWatchRuleById(id: string): Promise<WatchRule | null>;
  createWatchRule(input: CreateWatchRuleInput): Promise<WatchRule>;
  updateWatchRule(id: string, patch: Partial<Omit<WatchRule, 'id'>>): Promise<WatchRule | null>;
  upsertWatchRule(rule: WatchRule): Promise<WatchRule>;
  deleteWatchRule(id: string): Promise<boolean>;

  getSettings(): Promise<AppSettings>;
  updateSettings(patch: Partial<AppSettings>): Promise<AppSettings>;
  getMetaValue<T>(key: string, fallback: T): Promise<T>;
  setMetaValue<T>(key: string, value: T): Promise<void>;

  hasAlertBeenSent(dealId: string, channel: string): Promise<boolean>;
  recordAlertSent(dealId: string, channel: string, sentAtIso?: string): Promise<void>;

  exportBackup(): Promise<BackupPayload>;
  importBackup(payload: BackupPayload): Promise<{
    deals: number;
    trials: number;
    feeds: number;
    watchRules: number;
  }>;

  clearAllData(): Promise<void>;
  close(): Promise<void>;
}

export type { DealLane };
