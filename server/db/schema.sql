PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS deals (
  id TEXT PRIMARY KEY,
  dedupe_key TEXT NOT NULL UNIQUE,
  canonical_url TEXT NOT NULL,
  direct_url TEXT,
  source_url TEXT,
  link_status TEXT NOT NULL DEFAULT 'UNKNOWN',
  link_resolved_at TEXT,
  merchant TEXT NOT NULL,
  clean_title TEXT NOT NULL,
  raw_title TEXT NOT NULL,
  sanitized_summary TEXT NOT NULL DEFAULT '',
  lane TEXT NOT NULL,
  sub_category TEXT NOT NULL DEFAULT 'GENERAL',
  sale_price REAL,
  orig_price REAL,
  discount_pct REAL,
  value_label TEXT NOT NULL DEFAULT '',
  promo_code TEXT,
  promo_code_confidence TEXT NOT NULL DEFAULT 'NONE',
  trap_flags_json TEXT NOT NULL DEFAULT '[]',
  has_hard_trap INTEGER NOT NULL DEFAULT 0,
  rule_score REAL NOT NULL DEFAULT 0,
  ai_score REAL,
  ai_summary TEXT,
  final_score REAL NOT NULL DEFAULT 0,
  community_score INTEGER,
  seen_count INTEGER NOT NULL DEFAULT 1,
  heat_score REAL NOT NULL DEFAULT 0,
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  expires_at TEXT,
  is_expired INTEGER NOT NULL DEFAULT 0,
  is_saved INTEGER NOT NULL DEFAULT 0,
  is_dismissed INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS deal_sources (
  id TEXT PRIMARY KEY,
  deal_id TEXT NOT NULL,
  feed_id TEXT NOT NULL,
  feed_name TEXT NOT NULL,
  source_url TEXT NOT NULL,
  source_title TEXT NOT NULL,
  published_at TEXT NOT NULL,
  FOREIGN KEY (deal_id) REFERENCES deals(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS feed_configs (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  url TEXT NOT NULL UNIQUE,
  category_hint TEXT NOT NULL DEFAULT 'ALL',
  feed_type TEXT NOT NULL DEFAULT 'RSS',
  enabled INTEGER NOT NULL DEFAULT 1,
  poll_interval_min INTEGER NOT NULL DEFAULT 30,
  etag TEXT,
  last_modified TEXT,
  last_ok_at TEXT,
  last_error TEXT,
  status TEXT NOT NULL DEFAULT 'OK',
  consecutive_failures INTEGER NOT NULL DEFAULT 0,
  next_retry_at TEXT,
  last_item_count INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS tracked_trials (
  id TEXT PRIMARY KEY,
  deal_id TEXT,
  title TEXT NOT NULL,
  merchant TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'TRIAL',
  started_at TEXT NOT NULL,
  cancel_by_at TEXT NOT NULL,
  renewal_cost REAL,
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'ACTIVE',
  FOREIGN KEY (deal_id) REFERENCES deals(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS watch_rules (
  id TEXT PRIMARY KEY,
  keyword TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'BOOST',
  notify INTEGER NOT NULL DEFAULT 0,
  min_score REAL NOT NULL DEFAULT 7.0
);

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS alert_log (
  id TEXT PRIMARY KEY,
  deal_id TEXT NOT NULL,
  channel TEXT NOT NULL,
  sent_at TEXT NOT NULL,
  UNIQUE(deal_id, channel)
);

CREATE INDEX IF NOT EXISTS idx_deals_lane_score ON deals(lane, final_score DESC);
CREATE INDEX IF NOT EXISTS idx_deals_last_seen ON deals(last_seen_at DESC);
CREATE INDEX IF NOT EXISTS idx_deals_heat ON deals(heat_score DESC);
CREATE INDEX IF NOT EXISTS idx_deals_expires ON deals(expires_at ASC);
CREATE INDEX IF NOT EXISTS idx_deal_sources_deal_id ON deal_sources(deal_id);
CREATE INDEX IF NOT EXISTS idx_tracked_trials_status_cancel ON tracked_trials(status, cancel_by_at ASC);
