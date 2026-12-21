import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import {
  JUNK_BLOCKLIST_VERSION,
  type AppSettings,
  type BackupPayload,
  type Deal,
  type DealQueryFilter,
  type DealSource,
  type DealUpsertInput,
  type DealWithSources,
  type FeedConfig,
  type LaneCounts,
  type LinkStatus,
  type TrackedTrial,
  type TrialStatus,
  type WatchRule,
} from '../../shared/types.js';
import { filterDealsByQuality } from '../engine/qualityGate.js';
import {
  computeWatchAdjustedScore,
  fromBool,
  mapDealRow,
  mapDealSourceRow,
  mapFeedRow,
  mapTrialRow,
  mapWatchRuleRow,
  normalizeAppSettings,
  safeJsonParse,
  type DealRow,
  type DealSourceRow,
  type FeedRow,
  type TrialRow,
  type WatchRuleRow,
} from './mappers.js';
import type {
  CreateFeedInput,
  CreateTrialInput,
  CreateWatchRuleInput,
  DealListResult,
  DealRepository,
} from './repositoryTypes.js';

export type { DealRepository } from './repositoryTypes.js';

function resolveSchemaPath(): string {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const candidate = path.join(currentDir, 'schema.sql');
  if (fs.existsSync(candidate)) return candidate;
  return path.resolve(process.cwd(), 'server', 'db', 'schema.sql');
}

function emptyLaneCounts(): LaneCounts {
  return { ALL: 0, FREEBIE: 0, BOGO: 0, COUPON: 0, TRIAL: 0, OTHER: 0 };
}

export class SqliteDealRepository implements DealRepository {
  private readonly db: Database.Database;

  constructor(dbPath: string) {
    const resolved = path.resolve(dbPath);
    fs.mkdirSync(path.dirname(resolved), { recursive: true });
    this.db = new Database(resolved);
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('foreign_keys = ON');
    const schemaSql = fs.readFileSync(resolveSchemaPath(), 'utf8');
    this.db.exec(schemaSql);
    const feedCols = this.db.prepare('PRAGMA table_info(feed_configs)').all() as Array<{ name: string }>;
    if (!feedCols.some((c) => c.name === 'feed_type')) {
      this.db.exec("ALTER TABLE feed_configs ADD COLUMN feed_type TEXT NOT NULL DEFAULT 'RSS'");
    }
    const dealCols = this.db.prepare('PRAGMA table_info(deals)').all() as Array<{ name: string }>;
    const dealColSet = new Set(dealCols.map((c) => c.name));
    if (!dealColSet.has('community_score')) {
      this.db.exec('ALTER TABLE deals ADD COLUMN community_score INTEGER');
    }
    if (!dealColSet.has('direct_url')) {
      this.db.exec('ALTER TABLE deals ADD COLUMN direct_url TEXT');
    }
    if (!dealColSet.has('source_url')) {
      this.db.exec('ALTER TABLE deals ADD COLUMN source_url TEXT');
      this.db.exec('UPDATE deals SET source_url = canonical_url WHERE source_url IS NULL');
    }
    if (!dealColSet.has('link_status')) {
      this.db.exec("ALTER TABLE deals ADD COLUMN link_status TEXT NOT NULL DEFAULT 'UNKNOWN'");
    }
    if (!dealColSet.has('link_resolved_at')) {
      this.db.exec('ALTER TABLE deals ADD COLUMN link_resolved_at TEXT');
    }
  }

  private attachSources(rows: DealRow[]): DealWithSources[] {
    if (rows.length === 0) return [];
    const ids = rows.map((r) => r.id);
    const placeholders = ids.map(() => '?').join(',');
    const sourceRows = this.db
      .prepare(
        `SELECT * FROM deal_sources WHERE deal_id IN (${placeholders}) ORDER BY published_at DESC`,
      )
      .all(...ids) as DealSourceRow[];
    const byDeal = new Map<string, DealSource[]>();
    for (const sRow of sourceRows) {
      const mapped = mapDealSourceRow(sRow);
      const list = byDeal.get(mapped.dealId);
      if (list) list.push(mapped);
      else byDeal.set(mapped.dealId, [mapped]);
    }
    return rows.map((row) => ({ ...mapDealRow(row), sources: byDeal.get(row.id) ?? [] }));
  }

  private getRulesSync(): WatchRule[] {
    const rows = this.db.prepare('SELECT * FROM watch_rules ORDER BY keyword ASC').all() as WatchRuleRow[];
    return rows.map(mapWatchRuleRow);
  }

  async listDeals(filter: DealQueryFilter = {}): Promise<DealListResult> {
    const settings = await this.getSettings();
    const rules = this.getRulesSync();

    const conditions: string[] = [];
    const params: unknown[] = [];
    if (!filter.includeDismissed) conditions.push('is_dismissed = 0');
    if (filter.savedOnly) conditions.push('is_saved = 1');
    if (filter.subCategory) {
      conditions.push('sub_category = ?');
      params.push(filter.subCategory);
    }
    if (filter.q?.trim()) {
      const like = `%${filter.q.trim().toLowerCase()}%`;
      conditions.push(
        "(LOWER(clean_title) LIKE ? OR LOWER(merchant) LIKE ? OR LOWER(COALESCE(promo_code, '')) LIKE ?)",
      );
      params.push(like, like, like);
    }

    const activeHideTraps = { ...settings.hideTraps, ...(filter.hideTraps ?? {}) };
    const hiddenFlags = Object.entries(activeHideTraps)
      .filter(([, hidden]) => Boolean(hidden))
      .map(([flag]) => flag);
    if (hiddenFlags.includes('EXPIRED')) conditions.push('is_expired = 0');
    for (const flag of hiddenFlags) {
      conditions.push('trap_flags_json NOT LIKE ?');
      params.push(`%"${flag}"%`);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const orderMap: Record<string, string> = {
      hot: 'heat_score DESC, final_score DESC, last_seen_at DESC',
      score: 'final_score DESC, heat_score DESC, last_seen_at DESC',
      newest: 'last_seen_at DESC, final_score DESC',
      expiring: 'CASE WHEN expires_at IS NULL THEN 1 ELSE 0 END ASC, expires_at ASC, final_score DESC',
    };
    const orderBy = orderMap[filter.sort ?? 'hot'] ?? orderMap.hot;
    const limit = Math.max(1, Math.min(200, filter.limit ?? 60));
    const offset = Math.max(0, filter.offset ?? 0);

    const rows = this.db
      .prepare(`SELECT * FROM deals ${where} ORDER BY ${orderBy} LIMIT 500`)
      .all(...params) as DealRow[];
    const qualityFiltered = filterDealsByQuality(this.attachSources(rows), {
      settings,
      watchRules: rules,
      qualityMode: filter.qualityMode ?? settings.qualityMode,
      minScore: filter.minScore,
      minCommunityThumbs: filter.minCommunityThumbs,
      savedOnly: filter.savedOnly,
      includeDismissed: filter.includeDismissed,
    });

    const countsByLane = emptyLaneCounts();
    for (const d of qualityFiltered) {
      if (d.lane in countsByLane) countsByLane[d.lane] += 1;
      countsByLane.ALL += 1;
    }

    const laneFiltered = filter.lane
      ? qualityFiltered.filter((d) => d.lane === filter.lane)
      : qualityFiltered;

    return {
      deals: laneFiltered.slice(offset, offset + limit),
      total: laneFiltered.length,
      countsByLane,
    };
  }

  async getDealById(id: string): Promise<DealWithSources | null> {
    const row = this.db.prepare('SELECT * FROM deals WHERE id = ?').get(id) as DealRow | undefined;
    return row ? (this.attachSources([row])[0] ?? null) : null;
  }

  async getDealByDedupeKey(dedupeKey: string): Promise<DealWithSources | null> {
    const row = this.db
      .prepare('SELECT * FROM deals WHERE dedupe_key = ?')
      .get(dedupeKey) as DealRow | undefined;
    return row ? (this.attachSources([row])[0] ?? null) : null;
  }

  async findRecentDeals(sinceIso: string): Promise<DealWithSources[]> {
    const rows = this.db
      .prepare('SELECT * FROM deals WHERE last_seen_at >= ? ORDER BY last_seen_at DESC')
      .all(sinceIso) as DealRow[];
    return this.attachSources(rows);
  }

  async upsertDeal(input: DealUpsertInput): Promise<DealWithSources> {
    const existing = this.db
      .prepare('SELECT id, is_saved, is_dismissed, ai_score, ai_summary FROM deals WHERE dedupe_key = ?')
      .get(input.dedupeKey) as
      | { id: string; is_saved: number; is_dismissed: number; ai_score: number | null; ai_summary: string | null }
      | undefined;

    const id = existing?.id ?? input.id ?? crypto.randomUUID();
    const aiScore = input.aiScore !== undefined ? input.aiScore : (existing?.ai_score ?? null);
    const aiSummary = input.aiSummary !== undefined ? input.aiSummary : (existing?.ai_summary ?? null);
    const { finalScore } = computeWatchAdjustedScore(
      { ruleScore: input.ruleScore, aiScore, cleanTitle: input.cleanTitle, merchant: input.merchant, sanitizedSummary: input.sanitizedSummary },
      this.getRulesSync(),
    );

    const tx = this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO deals (
            id, dedupe_key, canonical_url, direct_url, source_url, link_status, link_resolved_at,
            merchant, clean_title, raw_title, sanitized_summary,
            lane, sub_category, sale_price, orig_price, discount_pct, value_label,
            promo_code, promo_code_confidence, trap_flags_json, has_hard_trap,
            rule_score, ai_score, ai_summary, final_score, community_score, seen_count, heat_score,
            first_seen_at, last_seen_at, expires_at, is_expired, is_saved, is_dismissed
          ) VALUES (
            ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
          )
          ON CONFLICT(dedupe_key) DO UPDATE SET
            canonical_url = excluded.canonical_url,
            direct_url = CASE
              WHEN deals.link_status = 'DIRECT' AND deals.direct_url IS NOT NULL THEN deals.direct_url
              WHEN excluded.link_status = 'DIRECT' AND excluded.direct_url IS NOT NULL THEN excluded.direct_url
              ELSE COALESCE(excluded.direct_url, deals.direct_url)
            END,
            source_url = COALESCE(deals.source_url, excluded.source_url, excluded.canonical_url),
            link_status = CASE
              WHEN deals.link_status = 'DIRECT' THEN 'DIRECT'
              WHEN excluded.link_status = 'DIRECT' THEN 'DIRECT'
              WHEN deals.link_status = 'RESOLVE_FAILED' AND excluded.link_status = 'REDIRECT_PENDING' THEN 'RESOLVE_FAILED'
              WHEN excluded.link_status != 'UNKNOWN' THEN excluded.link_status
              ELSE deals.link_status
            END,
            link_resolved_at = CASE
              WHEN deals.link_status = 'DIRECT' AND deals.link_resolved_at IS NOT NULL THEN deals.link_resolved_at
              WHEN excluded.link_status = 'DIRECT' AND excluded.link_resolved_at IS NOT NULL THEN excluded.link_resolved_at
              ELSE COALESCE(deals.link_resolved_at, excluded.link_resolved_at)
            END,
            merchant = excluded.merchant,
            clean_title = excluded.clean_title, raw_title = excluded.raw_title,
            sanitized_summary = excluded.sanitized_summary, lane = excluded.lane,
            sub_category = excluded.sub_category, sale_price = excluded.sale_price,
            orig_price = excluded.orig_price, discount_pct = excluded.discount_pct,
            value_label = excluded.value_label, promo_code = excluded.promo_code,
            promo_code_confidence = excluded.promo_code_confidence,
            trap_flags_json = excluded.trap_flags_json, has_hard_trap = excluded.has_hard_trap,
            rule_score = excluded.rule_score, ai_score = COALESCE(excluded.ai_score, deals.ai_score),
            ai_summary = COALESCE(excluded.ai_summary, deals.ai_summary),
            final_score = excluded.final_score,
            community_score = COALESCE(excluded.community_score, deals.community_score),
            seen_count = excluded.seen_count,
            heat_score = excluded.heat_score, last_seen_at = excluded.last_seen_at,
            expires_at = excluded.expires_at, is_expired = excluded.is_expired`,
        )
        .run(
          id, input.dedupeKey, input.canonicalUrl,
          input.directUrl ?? null,
          input.sourceUrl ?? input.canonicalUrl,
          input.linkStatus ?? 'UNKNOWN',
          input.linkResolvedAt ?? null,
          input.merchant, input.cleanTitle, input.rawTitle,
          input.sanitizedSummary, input.lane, input.subCategory, input.salePrice, input.origPrice,
          input.discountPct, input.valueLabel, input.promoCode, input.promoCodeConfidence,
          JSON.stringify(input.trapFlags), fromBool(input.hasHardTrap), input.ruleScore, aiScore,
          aiSummary, finalScore, input.communityScore ?? null, input.seenCount, input.heatScore,
          input.firstSeenAt, input.lastSeenAt, input.expiresAt, fromBool(input.isExpired),
          fromBool(input.isSaved ?? (existing ? existing.is_saved === 1 : false)),
          fromBool(input.isDismissed ?? (existing ? existing.is_dismissed === 1 : false)),
        );
      if (input.sources && input.sources.length > 0) {
        const stmt = this.db.prepare(
          `INSERT OR IGNORE INTO deal_sources (id, deal_id, feed_id, feed_name, source_url, source_title, published_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        );
        for (const s of input.sources) {
          stmt.run(s.id, id, s.feedId, s.feedName, s.sourceUrl, s.sourceTitle, s.publishedAt);
        }
      }
    });
    tx();
    return (await this.getDealById(id))!;
  }

  async addDealSource(source: DealSource): Promise<void> {
    this.db
      .prepare(
        `INSERT OR IGNORE INTO deal_sources (id, deal_id, feed_id, feed_name, source_url, source_title, published_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(source.id, source.dealId, source.feedId, source.feedName, source.sourceUrl, source.sourceTitle, source.publishedAt);
  }

  async updateDealFlags(id: string, patch: { isSaved?: boolean; isDismissed?: boolean }): Promise<DealWithSources | null> {
    const existing = await this.getDealById(id);
    if (!existing) return null;
    this.db
      .prepare('UPDATE deals SET is_saved = ?, is_dismissed = ? WHERE id = ?')
      .run(fromBool(patch.isSaved ?? existing.isSaved), fromBool(patch.isDismissed ?? existing.isDismissed), id);
    return this.getDealById(id);
  }

  async updateDealLink(
    id: string,
    patch: { directUrl: string | null; linkStatus: LinkStatus; linkResolvedAt: string | null },
  ): Promise<DealWithSources | null> {
    const existing = await this.getDealById(id);
    if (!existing) return null;
    this.db
      .prepare('UPDATE deals SET direct_url = ?, link_status = ?, link_resolved_at = ? WHERE id = ?')
      .run(patch.directUrl, patch.linkStatus, patch.linkResolvedAt, id);
    return this.getDealById(id);
  }

  async updateDealAi(
    id: string,
    ai: { aiScore: number; aiSummary: string; trapFlags?: Deal['trapFlags']; hasHardTrap?: boolean },
  ): Promise<DealWithSources | null> {
    const existing = await this.getDealById(id);
    if (!existing) return null;
    const { finalScore } = computeWatchAdjustedScore(
      { ruleScore: existing.ruleScore, aiScore: ai.aiScore, cleanTitle: existing.cleanTitle, merchant: existing.merchant, sanitizedSummary: existing.sanitizedSummary },
      this.getRulesSync(),
    );
    const trapFlags = ai.trapFlags ?? existing.trapFlags;
    const hasHardTrap = ai.hasHardTrap ?? existing.hasHardTrap;
    this.db
      .prepare('UPDATE deals SET ai_score = ?, ai_summary = ?, final_score = ?, trap_flags_json = ?, has_hard_trap = ? WHERE id = ?')
      .run(ai.aiScore, ai.aiSummary, finalScore, JSON.stringify(trapFlags), fromBool(hasHardTrap), id);
    return this.getDealById(id);
  }

  async recomputeWatchScores(): Promise<number> {
    const rules = this.getRulesSync();
    const rows = this.db
      .prepare('SELECT id, rule_score, ai_score, clean_title, merchant, sanitized_summary FROM deals')
      .all() as Pick<DealRow, 'id' | 'rule_score' | 'ai_score' | 'clean_title' | 'merchant' | 'sanitized_summary'>[];
    const stmt = this.db.prepare('UPDATE deals SET final_score = ? WHERE id = ?');
    const tx = this.db.transaction(() => {
      for (const row of rows) {
        const { finalScore } = computeWatchAdjustedScore(
          { ruleScore: row.rule_score, aiScore: row.ai_score, cleanTitle: row.clean_title, merchant: row.merchant, sanitizedSummary: row.sanitized_summary },
          rules,
        );
        stmt.run(finalScore, row.id);
      }
    });
    tx();
    return rows.length;
  }

  async getCountsByLane(includeDismissed = false): Promise<LaneCounts> {
    const where = includeDismissed ? '' : 'WHERE is_dismissed = 0';
    const rows = this.db.prepare(`SELECT lane, COUNT(*) as cnt FROM deals ${where} GROUP BY lane`).all() as { lane: string; cnt: number }[];
    const counts = emptyLaneCounts();
    for (const row of rows) {
      if (row.lane in counts && row.lane !== 'ALL') counts[row.lane as keyof LaneCounts] = row.cnt;
      counts.ALL += row.cnt;
    }
    return counts;
  }

  async listFeeds(): Promise<FeedConfig[]> {
    const rows = this.db.prepare('SELECT * FROM feed_configs ORDER BY name ASC').all() as FeedRow[];
    return rows.map(mapFeedRow);
  }
  async getFeedById(id: string): Promise<FeedConfig | null> {
    const row = this.db.prepare('SELECT * FROM feed_configs WHERE id = ?').get(id) as FeedRow | undefined;
    return row ? mapFeedRow(row) : null;
  }
  async createFeed(input: CreateFeedInput): Promise<FeedConfig> {
    const id = input.id ?? crypto.randomUUID();
    this.db
      .prepare('INSERT INTO feed_configs (id, name, url, category_hint, feed_type, enabled, poll_interval_min, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, input.name, input.url, input.categoryHint, input.feedType ?? 'RSS', fromBool(input.enabled), input.pollIntervalMin, input.enabled ? 'OK' : 'DISABLED');
    return (await this.getFeedById(id))!;
  }
  async updateFeed(id: string, patch: Partial<Omit<FeedConfig, 'id'>>): Promise<FeedConfig | null> {
    const existing = await this.getFeedById(id);
    if (!existing) return null;
    const m: FeedConfig = { ...existing, ...patch };
    this.db
      .prepare(`UPDATE feed_configs SET name=?, url=?, category_hint=?, feed_type=?, enabled=?, poll_interval_min=?, etag=?, last_modified=?, last_ok_at=?, last_error=?, status=?, consecutive_failures=?, next_retry_at=?, last_item_count=? WHERE id=?`)
      .run(m.name, m.url, m.categoryHint, m.feedType, fromBool(m.enabled), m.pollIntervalMin, m.etag, m.lastModified, m.lastOkAt, m.lastError, m.status, m.consecutiveFailures, m.nextRetryAt, m.lastItemCount, id);
    return this.getFeedById(id);
  }
  async upsertFeed(feed: Partial<FeedConfig> & Pick<FeedConfig, 'id' | 'name' | 'url'>): Promise<FeedConfig> {
    const existing = this.db.prepare('SELECT id FROM feed_configs WHERE url = ? OR id = ?').get(feed.url, feed.id) as { id: string } | undefined;
    const enabled = feed.enabled ?? true;
    const id = existing?.id ?? feed.id;
    this.db
      .prepare(`INSERT INTO feed_configs (id, name, url, category_hint, feed_type, enabled, poll_interval_min, etag, last_modified, last_ok_at, last_error, status, consecutive_failures, next_retry_at, last_item_count)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(url) DO UPDATE SET name=excluded.name, category_hint=excluded.category_hint, feed_type=excluded.feed_type, enabled=excluded.enabled, poll_interval_min=excluded.poll_interval_min, status=excluded.status`)
      .run(id, feed.name, feed.url, feed.categoryHint ?? 'ALL', feed.feedType ?? 'RSS', fromBool(enabled), feed.pollIntervalMin ?? 30, feed.etag ?? null, feed.lastModified ?? null, feed.lastOkAt ?? null, feed.lastError ?? null, feed.status ?? (enabled ? 'OK' : 'DISABLED'), feed.consecutiveFailures ?? 0, feed.nextRetryAt ?? null, feed.lastItemCount ?? 0);
    return (await this.getFeedById(id))!;
  }
  async deleteFeed(id: string): Promise<boolean> {
    return this.db.prepare('DELETE FROM feed_configs WHERE id = ?').run(id).changes > 0;
  }

  async listTrials(status?: TrialStatus): Promise<TrackedTrial[]> {
    const rows = (status
      ? this.db.prepare('SELECT * FROM tracked_trials WHERE status = ? ORDER BY cancel_by_at ASC').all(status)
      : this.db.prepare('SELECT * FROM tracked_trials ORDER BY cancel_by_at ASC').all()) as TrialRow[];
    return rows.map(mapTrialRow);
  }
  async getTrialById(id: string): Promise<TrackedTrial | null> {
    const row = this.db.prepare('SELECT * FROM tracked_trials WHERE id = ?').get(id) as TrialRow | undefined;
    return row ? mapTrialRow(row) : null;
  }
  async createTrial(input: CreateTrialInput): Promise<TrackedTrial> {
    const id = input.id ?? crypto.randomUUID();
    this.db
      .prepare('INSERT INTO tracked_trials (id, deal_id, title, merchant, kind, started_at, cancel_by_at, renewal_cost, notes, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, input.dealId ?? null, input.title, input.merchant, input.kind, input.startedAt, input.cancelByAt, input.renewalCost ?? null, input.notes ?? '', input.status ?? 'ACTIVE');
    return (await this.getTrialById(id))!;
  }
  async updateTrial(id: string, patch: Partial<Omit<TrackedTrial, 'id'>>): Promise<TrackedTrial | null> {
    const existing = await this.getTrialById(id);
    if (!existing) return null;
    const m: TrackedTrial = { ...existing, ...patch };
    this.db
      .prepare('UPDATE tracked_trials SET deal_id=?, title=?, merchant=?, kind=?, started_at=?, cancel_by_at=?, renewal_cost=?, notes=?, status=? WHERE id=?')
      .run(m.dealId, m.title, m.merchant, m.kind, m.startedAt, m.cancelByAt, m.renewalCost, m.notes, m.status, id);
    return this.getTrialById(id);
  }
  async upsertTrial(t: TrackedTrial): Promise<TrackedTrial> {
    this.db
      .prepare(`INSERT INTO tracked_trials (id, deal_id, title, merchant, kind, started_at, cancel_by_at, renewal_cost, notes, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET title=excluded.title, merchant=excluded.merchant, kind=excluded.kind, started_at=excluded.started_at, cancel_by_at=excluded.cancel_by_at, renewal_cost=excluded.renewal_cost, notes=excluded.notes, status=excluded.status`)
      .run(t.id, t.dealId, t.title, t.merchant, t.kind, t.startedAt, t.cancelByAt, t.renewalCost, t.notes, t.status);
    return (await this.getTrialById(t.id))!;
  }
  async deleteTrial(id: string): Promise<boolean> {
    return this.db.prepare('DELETE FROM tracked_trials WHERE id = ?').run(id).changes > 0;
  }
  async countExpiringTrials(withinDays = 7): Promise<number> {
    const cutoff = new Date(Date.now() + withinDays * 86_400_000).toISOString();
    const row = this.db
      .prepare("SELECT COUNT(*) as cnt FROM tracked_trials WHERE status = 'ACTIVE' AND cancel_by_at <= ?")
      .get(cutoff) as { cnt: number };
    return row.cnt;
  }

  async listWatchRules(): Promise<WatchRule[]> {
    return this.getRulesSync();
  }
  async getWatchRuleById(id: string): Promise<WatchRule | null> {
    const row = this.db.prepare('SELECT * FROM watch_rules WHERE id = ?').get(id) as WatchRuleRow | undefined;
    return row ? mapWatchRuleRow(row) : null;
  }
  async createWatchRule(input: CreateWatchRuleInput): Promise<WatchRule> {
    const id = input.id ?? crypto.randomUUID();
    this.db.prepare('INSERT INTO watch_rules (id, keyword, mode, notify, min_score) VALUES (?, ?, ?, ?, ?)').run(id, input.keyword.trim(), input.mode, fromBool(input.notify), input.minScore);
    await this.recomputeWatchScores();
    return (await this.getWatchRuleById(id))!;
  }
  async updateWatchRule(id: string, patch: Partial<Omit<WatchRule, 'id'>>): Promise<WatchRule | null> {
    const existing = await this.getWatchRuleById(id);
    if (!existing) return null;
    const m: WatchRule = { ...existing, ...patch };
    this.db.prepare('UPDATE watch_rules SET keyword=?, mode=?, notify=?, min_score=? WHERE id=?').run(m.keyword.trim(), m.mode, fromBool(m.notify), m.minScore, id);
    await this.recomputeWatchScores();
    return this.getWatchRuleById(id);
  }
  async upsertWatchRule(rule: WatchRule): Promise<WatchRule> {
    this.db
      .prepare(`INSERT INTO watch_rules (id, keyword, mode, notify, min_score) VALUES (?, ?, ?, ?, ?)
                ON CONFLICT(id) DO UPDATE SET keyword=excluded.keyword, mode=excluded.mode, notify=excluded.notify, min_score=excluded.min_score`)
      .run(rule.id, rule.keyword.trim(), rule.mode, fromBool(rule.notify), rule.minScore);
    await this.recomputeWatchScores();
    return (await this.getWatchRuleById(rule.id))!;
  }
  async deleteWatchRule(id: string): Promise<boolean> {
    const deleted = this.db.prepare('DELETE FROM watch_rules WHERE id = ?').run(id).changes > 0;
    if (deleted) await this.recomputeWatchScores();
    return deleted;
  }

  async getSettings(): Promise<AppSettings> {
    const saved = await this.getMetaValue<Partial<AppSettings>>('app_settings', {});
    return normalizeAppSettings(saved);
  }
  async updateSettings(patch: Partial<AppSettings>): Promise<AppSettings> {
    const current = await this.getSettings();
    const next: AppSettings = {
      ...current,
      ...patch,
      hideTraps: { ...current.hideTraps, ...(patch.hideTraps ?? {}) },
      junkBlocklist: Array.isArray(patch.junkBlocklist) ? patch.junkBlocklist : current.junkBlocklist,
      junkBlocklistVersion: JUNK_BLOCKLIST_VERSION,
      trinketBlocklist: Array.isArray(patch.trinketBlocklist)
        ? patch.trinketBlocklist
        : current.trinketBlocklist,
    };
    await this.setMetaValue('app_settings', next);
    return next;
  }
  async getMetaValue<T>(key: string, fallback: T): Promise<T> {
    const row = this.db.prepare('SELECT value_json FROM app_settings WHERE key = ?').get(key) as { value_json: string } | undefined;
    return safeJsonParse<T>(row?.value_json, fallback);
  }
  async setMetaValue<T>(key: string, value: T): Promise<void> {
    this.db
      .prepare(`INSERT INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?)
                ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json, updated_at=excluded.updated_at`)
      .run(key, JSON.stringify(value), new Date().toISOString());
  }

  async hasAlertBeenSent(dealId: string, channel: string): Promise<boolean> {
    return Boolean(this.db.prepare('SELECT 1 FROM alert_log WHERE deal_id = ? AND channel = ?').get(dealId, channel));
  }
  async recordAlertSent(dealId: string, channel: string, sentAtIso = new Date().toISOString()): Promise<void> {
    this.db.prepare('INSERT OR IGNORE INTO alert_log (id, deal_id, channel, sent_at) VALUES (?, ?, ?, ?)').run(crypto.randomUUID(), dealId, channel, sentAtIso);
  }

  async exportBackup(): Promise<BackupPayload> {
    const rows = this.db.prepare('SELECT * FROM deals WHERE is_saved = 1 ORDER BY last_seen_at DESC').all() as DealRow[];
    const settings = await this.getSettings();
    const { webhookUrl: _omitted, ...safeSettings } = settings;
    return {
      version: 1,
      exportedAt: new Date().toISOString(),
      savedDeals: this.attachSources(rows),
      trackedTrials: await this.listTrials(),
      feedConfigs: await this.listFeeds(),
      watchRules: await this.listWatchRules(),
      settings: safeSettings,
    };
  }
  async importBackup(payload: BackupPayload) {
    let deals = 0, trials = 0, feeds = 0, watchRules = 0;
    for (const f of payload.feedConfigs) { await this.upsertFeed(f); feeds += 1; }
    for (const r of payload.watchRules) { await this.upsertWatchRule(r); watchRules += 1; }
    for (const d of payload.savedDeals) { await this.upsertDeal({ ...d, isSaved: true }); deals += 1; }
    for (const t of payload.trackedTrials) { await this.upsertTrial(t); trials += 1; }
    if (payload.settings) await this.updateSettings(payload.settings);
    return { deals, trials, feeds, watchRules };
  }

  async clearAllData(): Promise<void> {
    const tx = this.db.transaction(() => {
      this.db.exec('DELETE FROM deal_sources; DELETE FROM tracked_trials; DELETE FROM deals; DELETE FROM feed_configs; DELETE FROM watch_rules; DELETE FROM alert_log; DELETE FROM app_settings;');
    });
    tx();
  }
  async close(): Promise<void> {
    this.db.close();
  }
}
