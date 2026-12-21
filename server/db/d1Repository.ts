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
import type { D1DatabaseLike, D1PreparedStatementLike } from './d1Types.js';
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

const SOURCE_CHUNK_SIZE = 50;

function emptyLaneCounts(): LaneCounts {
  return { ALL: 0, FREEBIE: 0, BOGO: 0, COUPON: 0, TRIAL: 0, OTHER: 0 };
}

function uuid(): string {
  return globalThis.crypto.randomUUID();
}

export class D1DealRepository implements DealRepository {
  constructor(private readonly db: D1DatabaseLike) {}

  private async attachSources(rows: DealRow[]): Promise<DealWithSources[]> {
    if (rows.length === 0) return [];
    const byDeal = new Map<string, DealSource[]>();
    const ids = rows.map((r) => r.id);

    for (let i = 0; i < ids.length; i += SOURCE_CHUNK_SIZE) {
      const slice = ids.slice(i, i + SOURCE_CHUNK_SIZE);
      const placeholders = slice.map(() => '?').join(',');
      const res = await this.db
        .prepare(
          `SELECT * FROM deal_sources WHERE deal_id IN (${placeholders}) ORDER BY published_at DESC`,
        )
        .bind(...slice)
        .all<DealSourceRow>();
      for (const sRow of res.results ?? []) {
        const mapped = mapDealSourceRow(sRow);
        const list = byDeal.get(mapped.dealId);
        if (list) list.push(mapped);
        else byDeal.set(mapped.dealId, [mapped]);
      }
    }

    return rows.map((row) => ({ ...mapDealRow(row), sources: byDeal.get(row.id) ?? [] }));
  }

  async listDeals(filter: DealQueryFilter = {}): Promise<DealListResult> {
    const [settings, rules] = await Promise.all([this.getSettings(), this.listWatchRules()]);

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

    const rowsRes = await this.db
      .prepare(`SELECT * FROM deals ${where} ORDER BY ${orderBy} LIMIT 500`)
      .bind(...params)
      .all<DealRow>();
    const qualityFiltered = filterDealsByQuality(await this.attachSources(rowsRes.results ?? []), {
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
    const row = await this.db.prepare('SELECT * FROM deals WHERE id = ?').bind(id).first<DealRow>();
    return row ? ((await this.attachSources([row]))[0] ?? null) : null;
  }

  async getDealByDedupeKey(dedupeKey: string): Promise<DealWithSources | null> {
    const row = await this.db
      .prepare('SELECT * FROM deals WHERE dedupe_key = ?')
      .bind(dedupeKey)
      .first<DealRow>();
    return row ? ((await this.attachSources([row]))[0] ?? null) : null;
  }

  async findRecentDeals(sinceIso: string): Promise<DealWithSources[]> {
    const res = await this.db
      .prepare('SELECT * FROM deals WHERE last_seen_at >= ? ORDER BY last_seen_at DESC')
      .bind(sinceIso)
      .all<DealRow>();
    return this.attachSources(res.results ?? []);
  }

  async upsertDeal(input: DealUpsertInput): Promise<DealWithSources> {
    const [existing, rules] = await Promise.all([
      this.db
        .prepare('SELECT id, is_saved, is_dismissed, ai_score, ai_summary FROM deals WHERE dedupe_key = ?')
        .bind(input.dedupeKey)
        .first<{ id: string; is_saved: number; is_dismissed: number; ai_score: number | null; ai_summary: string | null }>(),
      this.listWatchRules(),
    ]);

    const id = existing?.id ?? input.id ?? uuid();
    const aiScore = input.aiScore !== undefined ? input.aiScore : (existing?.ai_score ?? null);
    const aiSummary = input.aiSummary !== undefined ? input.aiSummary : (existing?.ai_summary ?? null);
    const { finalScore } = computeWatchAdjustedScore(
      { ruleScore: input.ruleScore, aiScore, cleanTitle: input.cleanTitle, merchant: input.merchant, sanitizedSummary: input.sanitizedSummary },
      rules,
    );

    const stmts: D1PreparedStatementLike[] = [
      this.db
        .prepare(
          `INSERT INTO deals (
            id, dedupe_key, canonical_url, direct_url, source_url, link_status, link_resolved_at,
            merchant, clean_title, raw_title, sanitized_summary,
            lane, sub_category, sale_price, orig_price, discount_pct, value_label,
            promo_code, promo_code_confidence, trap_flags_json, has_hard_trap,
            rule_score, ai_score, ai_summary, final_score, community_score, seen_count, heat_score,
            first_seen_at, last_seen_at, expires_at, is_expired, is_saved, is_dismissed
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
        .bind(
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
        ),
    ];

    for (const s of input.sources ?? []) {
      stmts.push(
        this.db
          .prepare(
            `INSERT OR IGNORE INTO deal_sources (id, deal_id, feed_id, feed_name, source_url, source_title, published_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
          )
          .bind(s.id, id, s.feedId, s.feedName, s.sourceUrl, s.sourceTitle, s.publishedAt),
      );
    }

    await this.db.batch(stmts);
    return (await this.getDealById(id))!;
  }

  async addDealSource(source: DealSource): Promise<void> {
    await this.db
      .prepare(
        `INSERT OR IGNORE INTO deal_sources (id, deal_id, feed_id, feed_name, source_url, source_title, published_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(source.id, source.dealId, source.feedId, source.feedName, source.sourceUrl, source.sourceTitle, source.publishedAt)
      .run();
  }

  async updateDealFlags(id: string, patch: { isSaved?: boolean; isDismissed?: boolean }): Promise<DealWithSources | null> {
    const existing = await this.getDealById(id);
    if (!existing) return null;
    await this.db
      .prepare('UPDATE deals SET is_saved = ?, is_dismissed = ? WHERE id = ?')
      .bind(fromBool(patch.isSaved ?? existing.isSaved), fromBool(patch.isDismissed ?? existing.isDismissed), id)
      .run();
    return this.getDealById(id);
  }

  async updateDealLink(
    id: string,
    patch: { directUrl: string | null; linkStatus: LinkStatus; linkResolvedAt: string | null },
  ): Promise<DealWithSources | null> {
    const existing = await this.getDealById(id);
    if (!existing) return null;
    await this.db
      .prepare('UPDATE deals SET direct_url = ?, link_status = ?, link_resolved_at = ? WHERE id = ?')
      .bind(patch.directUrl, patch.linkStatus, patch.linkResolvedAt, id)
      .run();
    return this.getDealById(id);
  }

  async updateDealAi(
    id: string,
    ai: { aiScore: number; aiSummary: string; trapFlags?: Deal['trapFlags']; hasHardTrap?: boolean },
  ): Promise<DealWithSources | null> {
    const [existing, rules] = await Promise.all([this.getDealById(id), this.listWatchRules()]);
    if (!existing) return null;
    const { finalScore } = computeWatchAdjustedScore(
      { ruleScore: existing.ruleScore, aiScore: ai.aiScore, cleanTitle: existing.cleanTitle, merchant: existing.merchant, sanitizedSummary: existing.sanitizedSummary },
      rules,
    );
    await this.db
      .prepare('UPDATE deals SET ai_score = ?, ai_summary = ?, final_score = ?, trap_flags_json = ?, has_hard_trap = ? WHERE id = ?')
      .bind(ai.aiScore, ai.aiSummary, finalScore, JSON.stringify(ai.trapFlags ?? existing.trapFlags), fromBool(ai.hasHardTrap ?? existing.hasHardTrap), id)
      .run();
    return this.getDealById(id);
  }

  async recomputeWatchScores(): Promise<number> {
    const [rules, res] = await Promise.all([
      this.listWatchRules(),
      this.db
        .prepare('SELECT id, rule_score, ai_score, clean_title, merchant, sanitized_summary FROM deals')
        .all<Pick<DealRow, 'id' | 'rule_score' | 'ai_score' | 'clean_title' | 'merchant' | 'sanitized_summary'>>(),
    ]);
    const rows = res.results ?? [];
    if (rows.length === 0) return 0;
    const stmts = rows.map((row) => {
      const { finalScore } = computeWatchAdjustedScore(
        { ruleScore: row.rule_score, aiScore: row.ai_score, cleanTitle: row.clean_title, merchant: row.merchant, sanitizedSummary: row.sanitized_summary },
        rules,
      );
      return this.db.prepare('UPDATE deals SET final_score = ? WHERE id = ?').bind(finalScore, row.id);
    });
    for (let i = 0; i < stmts.length; i += 50) {
      await this.db.batch(stmts.slice(i, i + 50));
    }
    return rows.length;
  }

  async getCountsByLane(includeDismissed = false): Promise<LaneCounts> {
    const where = includeDismissed ? '' : 'WHERE is_dismissed = 0';
    const res = await this.db
      .prepare(`SELECT lane, COUNT(*) as cnt FROM deals ${where} GROUP BY lane`)
      .all<{ lane: string; cnt: number }>();
    const counts = emptyLaneCounts();
    for (const row of res.results ?? []) {
      if (row.lane in counts && row.lane !== 'ALL') counts[row.lane as keyof LaneCounts] = Number(row.cnt);
      counts.ALL += Number(row.cnt);
    }
    return counts;
  }

  async listFeeds(): Promise<FeedConfig[]> {
    const res = await this.db.prepare('SELECT * FROM feed_configs ORDER BY name ASC').all<FeedRow>();
    return (res.results ?? []).map(mapFeedRow);
  }
  async getFeedById(id: string): Promise<FeedConfig | null> {
    const row = await this.db.prepare('SELECT * FROM feed_configs WHERE id = ?').bind(id).first<FeedRow>();
    return row ? mapFeedRow(row) : null;
  }
  async createFeed(input: CreateFeedInput): Promise<FeedConfig> {
    const id = input.id ?? uuid();
    await this.db
      .prepare('INSERT INTO feed_configs (id, name, url, category_hint, feed_type, enabled, poll_interval_min, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(id, input.name, input.url, input.categoryHint, input.feedType ?? 'RSS', fromBool(input.enabled), input.pollIntervalMin, input.enabled ? 'OK' : 'DISABLED')
      .run();
    return (await this.getFeedById(id))!;
  }
  async updateFeed(id: string, patch: Partial<Omit<FeedConfig, 'id'>>): Promise<FeedConfig | null> {
    const existing = await this.getFeedById(id);
    if (!existing) return null;
    const m: FeedConfig = { ...existing, ...patch };
    await this.db
      .prepare('UPDATE feed_configs SET name=?, url=?, category_hint=?, feed_type=?, enabled=?, poll_interval_min=?, etag=?, last_modified=?, last_ok_at=?, last_error=?, status=?, consecutive_failures=?, next_retry_at=?, last_item_count=? WHERE id=?')
      .bind(m.name, m.url, m.categoryHint, m.feedType, fromBool(m.enabled), m.pollIntervalMin, m.etag, m.lastModified, m.lastOkAt, m.lastError, m.status, m.consecutiveFailures, m.nextRetryAt, m.lastItemCount, id)
      .run();
    return this.getFeedById(id);
  }
  async upsertFeed(feed: Partial<FeedConfig> & Pick<FeedConfig, 'id' | 'name' | 'url'>): Promise<FeedConfig> {
    const existing = await this.db
      .prepare('SELECT id FROM feed_configs WHERE url = ? OR id = ?')
      .bind(feed.url, feed.id)
      .first<{ id: string }>();
    const enabled = feed.enabled ?? true;
    const id = existing?.id ?? feed.id;
    await this.db
      .prepare(
        `INSERT INTO feed_configs (id, name, url, category_hint, feed_type, enabled, poll_interval_min, etag, last_modified, last_ok_at, last_error, status, consecutive_failures, next_retry_at, last_item_count)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(url) DO UPDATE SET name=excluded.name, category_hint=excluded.category_hint, feed_type=excluded.feed_type, enabled=excluded.enabled, poll_interval_min=excluded.poll_interval_min, status=excluded.status`,
      )
      .bind(id, feed.name, feed.url, feed.categoryHint ?? 'ALL', feed.feedType ?? 'RSS', fromBool(enabled), feed.pollIntervalMin ?? 30, feed.etag ?? null, feed.lastModified ?? null, feed.lastOkAt ?? null, feed.lastError ?? null, feed.status ?? (enabled ? 'OK' : 'DISABLED'), feed.consecutiveFailures ?? 0, feed.nextRetryAt ?? null, feed.lastItemCount ?? 0)
      .run();
    return (await this.getFeedById(id))!;
  }
  async deleteFeed(id: string): Promise<boolean> {
    const res = await this.db.prepare('DELETE FROM feed_configs WHERE id = ?').bind(id).run();
    return Number(res.meta?.changes ?? 0) > 0;
  }

  async listTrials(status?: TrialStatus): Promise<TrackedTrial[]> {
    const res = status
      ? await this.db.prepare('SELECT * FROM tracked_trials WHERE status = ? ORDER BY cancel_by_at ASC').bind(status).all<TrialRow>()
      : await this.db.prepare('SELECT * FROM tracked_trials ORDER BY cancel_by_at ASC').all<TrialRow>();
    return (res.results ?? []).map(mapTrialRow);
  }
  async getTrialById(id: string): Promise<TrackedTrial | null> {
    const row = await this.db.prepare('SELECT * FROM tracked_trials WHERE id = ?').bind(id).first<TrialRow>();
    return row ? mapTrialRow(row) : null;
  }
  async createTrial(input: CreateTrialInput): Promise<TrackedTrial> {
    const id = input.id ?? uuid();
    await this.db
      .prepare('INSERT INTO tracked_trials (id, deal_id, title, merchant, kind, started_at, cancel_by_at, renewal_cost, notes, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(id, input.dealId ?? null, input.title, input.merchant, input.kind, input.startedAt, input.cancelByAt, input.renewalCost ?? null, input.notes ?? '', input.status ?? 'ACTIVE')
      .run();
    return (await this.getTrialById(id))!;
  }
  async updateTrial(id: string, patch: Partial<Omit<TrackedTrial, 'id'>>): Promise<TrackedTrial | null> {
    const existing = await this.getTrialById(id);
    if (!existing) return null;
    const m: TrackedTrial = { ...existing, ...patch };
    await this.db
      .prepare('UPDATE tracked_trials SET deal_id=?, title=?, merchant=?, kind=?, started_at=?, cancel_by_at=?, renewal_cost=?, notes=?, status=? WHERE id=?')
      .bind(m.dealId, m.title, m.merchant, m.kind, m.startedAt, m.cancelByAt, m.renewalCost, m.notes, m.status, id)
      .run();
    return this.getTrialById(id);
  }
  async upsertTrial(t: TrackedTrial): Promise<TrackedTrial> {
    await this.db
      .prepare(
        `INSERT INTO tracked_trials (id, deal_id, title, merchant, kind, started_at, cancel_by_at, renewal_cost, notes, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET title=excluded.title, merchant=excluded.merchant, kind=excluded.kind, started_at=excluded.started_at, cancel_by_at=excluded.cancel_by_at, renewal_cost=excluded.renewal_cost, notes=excluded.notes, status=excluded.status`,
      )
      .bind(t.id, t.dealId, t.title, t.merchant, t.kind, t.startedAt, t.cancelByAt, t.renewalCost, t.notes, t.status)
      .run();
    return (await this.getTrialById(t.id))!;
  }
  async deleteTrial(id: string): Promise<boolean> {
    const res = await this.db.prepare('DELETE FROM tracked_trials WHERE id = ?').bind(id).run();
    return Number(res.meta?.changes ?? 0) > 0;
  }
  async countExpiringTrials(withinDays = 7): Promise<number> {
    const cutoff = new Date(Date.now() + withinDays * 86_400_000).toISOString();
    const row = await this.db
      .prepare("SELECT COUNT(*) as cnt FROM tracked_trials WHERE status = 'ACTIVE' AND cancel_by_at <= ?")
      .bind(cutoff)
      .first<{ cnt: number }>();
    return Number(row?.cnt ?? 0);
  }

  async listWatchRules(): Promise<WatchRule[]> {
    const res = await this.db.prepare('SELECT * FROM watch_rules ORDER BY keyword ASC').all<WatchRuleRow>();
    return (res.results ?? []).map(mapWatchRuleRow);
  }
  async getWatchRuleById(id: string): Promise<WatchRule | null> {
    const row = await this.db.prepare('SELECT * FROM watch_rules WHERE id = ?').bind(id).first<WatchRuleRow>();
    return row ? mapWatchRuleRow(row) : null;
  }
  async createWatchRule(input: CreateWatchRuleInput): Promise<WatchRule> {
    const id = input.id ?? uuid();
    await this.db
      .prepare('INSERT INTO watch_rules (id, keyword, mode, notify, min_score) VALUES (?, ?, ?, ?, ?)')
      .bind(id, input.keyword.trim(), input.mode, fromBool(input.notify), input.minScore)
      .run();
    await this.recomputeWatchScores();
    return (await this.getWatchRuleById(id))!;
  }
  async updateWatchRule(id: string, patch: Partial<Omit<WatchRule, 'id'>>): Promise<WatchRule | null> {
    const existing = await this.getWatchRuleById(id);
    if (!existing) return null;
    const m: WatchRule = { ...existing, ...patch };
    await this.db
      .prepare('UPDATE watch_rules SET keyword=?, mode=?, notify=?, min_score=? WHERE id=?')
      .bind(m.keyword.trim(), m.mode, fromBool(m.notify), m.minScore, id)
      .run();
    await this.recomputeWatchScores();
    return this.getWatchRuleById(id);
  }
  async upsertWatchRule(rule: WatchRule): Promise<WatchRule> {
    await this.db
      .prepare(
        `INSERT INTO watch_rules (id, keyword, mode, notify, min_score) VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET keyword=excluded.keyword, mode=excluded.mode, notify=excluded.notify, min_score=excluded.min_score`,
      )
      .bind(rule.id, rule.keyword.trim(), rule.mode, fromBool(rule.notify), rule.minScore)
      .run();
    await this.recomputeWatchScores();
    return (await this.getWatchRuleById(rule.id))!;
  }
  async deleteWatchRule(id: string): Promise<boolean> {
    const res = await this.db.prepare('DELETE FROM watch_rules WHERE id = ?').bind(id).run();
    const deleted = Number(res.meta?.changes ?? 0) > 0;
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
    const row = await this.db
      .prepare('SELECT value_json FROM app_settings WHERE key = ?')
      .bind(key)
      .first<{ value_json: string }>();
    return safeJsonParse<T>(row?.value_json, fallback);
  }
  async setMetaValue<T>(key: string, value: T): Promise<void> {
    await this.db
      .prepare(
        `INSERT INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json, updated_at=excluded.updated_at`,
      )
      .bind(key, JSON.stringify(value), new Date().toISOString())
      .run();
  }

  async hasAlertBeenSent(dealId: string, channel: string): Promise<boolean> {
    const row = await this.db
      .prepare('SELECT 1 as ok FROM alert_log WHERE deal_id = ? AND channel = ?')
      .bind(dealId, channel)
      .first<{ ok: number }>();
    return Boolean(row);
  }
  async recordAlertSent(dealId: string, channel: string, sentAtIso = new Date().toISOString()): Promise<void> {
    await this.db
      .prepare('INSERT OR IGNORE INTO alert_log (id, deal_id, channel, sent_at) VALUES (?, ?, ?, ?)')
      .bind(uuid(), dealId, channel, sentAtIso)
      .run();
  }

  async exportBackup(): Promise<BackupPayload> {
    const rowsRes = await this.db
      .prepare('SELECT * FROM deals WHERE is_saved = 1 ORDER BY last_seen_at DESC')
      .all<DealRow>();
    const [settings, savedDeals, trackedTrials, feedConfigs, watchRules] = await Promise.all([
      this.getSettings(),
      this.attachSources(rowsRes.results ?? []),
      this.listTrials(),
      this.listFeeds(),
      this.listWatchRules(),
    ]);
    const { webhookUrl: _omitted, ...safeSettings } = settings;
    return {
      version: 1,
      exportedAt: new Date().toISOString(),
      savedDeals,
      trackedTrials,
      feedConfigs,
      watchRules,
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
    await this.db.batch([
      this.db.prepare('DELETE FROM deal_sources'),
      this.db.prepare('DELETE FROM tracked_trials'),
      this.db.prepare('DELETE FROM deals'),
      this.db.prepare('DELETE FROM feed_configs'),
      this.db.prepare('DELETE FROM watch_rules'),
      this.db.prepare('DELETE FROM alert_log'),
      this.db.prepare('DELETE FROM app_settings'),
    ]);
  }
  async close(): Promise<void> {
    // D1 connections are managed by the Cloudflare Workers runtime.
  }
}
