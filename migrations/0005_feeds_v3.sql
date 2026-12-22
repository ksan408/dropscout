INSERT OR IGNORE INTO feed_configs (id, name, url, category_hint, feed_type, enabled, poll_interval_min, status) VALUES ('feed-epic-freebies', 'Epic Games Freebies', 'https://store-site-backend-static-ipv4.ak.epicgames.com/freeGamesPromotions?locale=en-US&country=US&allowCountries=US', 'FREEBIE', 'JSON_EPIC', 1, 30, 'OK');

INSERT OR IGNORE INTO feed_configs (id, name, url, category_hint, feed_type, enabled, poll_interval_min, status) VALUES ('feed-wario64-bsky', 'Wario64 (Bluesky)', 'https://bsky.app/profile/did:plc:knj5sw5al3sukl6vhkpi7637/rss', 'TECH', 'RSS', 1, 15, 'OK');

INSERT OR IGNORE INTO feed_configs (id, name, url, category_hint, feed_type, enabled, poll_interval_min, status) VALUES ('feed-toolguyd', 'ToolGuyd', 'https://toolguyd.com/feed/', 'GEAR', 'RSS', 1, 30, 'OK');
