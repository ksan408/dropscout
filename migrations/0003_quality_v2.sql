ALTER TABLE deals ADD COLUMN community_score INTEGER;

UPDATE feed_configs SET enabled = 0, status = 'DISABLED' WHERE id IN ('feed-hip2save', 'feed-money-saving-mom', 'feed-slickdeals-pop');

INSERT OR IGNORE INTO feed_configs (id, name, url, category_hint, feed_type, enabled, poll_interval_min, status) VALUES ('feed-steam-specials', 'Steam Specials (50%+ Off)', 'https://store.steampowered.com/api/featuredcategories/', 'COUPON', 'JSON_STEAM_SPECIALS', 1, 30, 'OK');

INSERT OR IGNORE INTO feed_configs (id, name, url, category_hint, feed_type, enabled, poll_interval_min, status) VALUES ('feed-ggdeals-freebies', 'GG.deals Freebies', 'https://gg.deals/us/news/freebies/feed/', 'FREEBIE', 'RSS', 0, 30, 'DISABLED');
