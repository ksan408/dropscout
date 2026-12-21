ALTER TABLE deals ADD COLUMN direct_url TEXT;

ALTER TABLE deals ADD COLUMN source_url TEXT;

ALTER TABLE deals ADD COLUMN link_status TEXT NOT NULL DEFAULT 'UNKNOWN';

ALTER TABLE deals ADD COLUMN link_resolved_at TEXT;

UPDATE deals SET source_url = canonical_url WHERE source_url IS NULL;
