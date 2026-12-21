-- Add feed_type support for zero-key JSON adapters (safe ALTER on existing D1 tables)
ALTER TABLE feed_configs ADD COLUMN feed_type TEXT NOT NULL DEFAULT 'RSS';

-- Remove dead Reddit public RSS feeds (ended November 2026)
DELETE FROM feed_configs WHERE url LIKE '%reddit.com/%';

-- Ensure curated starter feeds and JSON adapters exist without clobbering user tweaks
INSERT OR IGNORE INTO feed_configs (id, name, url, category_hint, feed_type, enabled, poll_interval_min, status)
VALUES
  ('feed-slickdeals-fp', 'Slickdeals Frontpage', 'https://slickdeals.net/newsearch.php?mode=frontpage&searcharea=deals&searchin=first&rss=1', 'ALL', 'RSS', 1, 15, 'OK'),
  ('feed-slickdeals-pop', 'Slickdeals Popular', 'https://slickdeals.net/newsearch.php?mode=popdeals&searcharea=deals&searchin=first&rss=1', 'ALL', 'RSS', 1, 20, 'OK'),
  ('feed-slickdeals-forum', 'Slickdeals Hot Deals Forum', 'https://slickdeals.net/newsearch.php?searchin=first&forumchoice%5B%5D=9&rss=1', 'ALL', 'RSS', 0, 30, 'DISABLED'),
  ('feed-gun-deals', 'gun.deals', 'https://gun.deals/rss.xml', 'GEAR', 'RSS', 1, 20, 'OK'),
  ('feed-dealnews', 'DealNews', 'https://www.dealnews.com/?rss=1', 'ALL', 'RSS', 1, 20, 'OK'),
  ('feed-9to5toys', '9to5Toys', 'https://9to5toys.com/feed/', 'TECH', 'RSS', 1, 20, 'OK'),
  ('feed-techbargains', 'TechBargains', 'https://www.techbargains.com/rss.xml', 'TECH', 'RSS', 1, 30, 'OK'),
  ('feed-doctor-of-credit', 'Doctor of Credit', 'https://www.doctorofcredit.com/feed/', 'COUPON', 'RSS', 1, 30, 'OK'),
  ('feed-hip2save', 'Hip2Save', 'https://hip2save.com/feed/', 'BOGO', 'RSS', 1, 20, 'OK'),
  ('feed-money-saving-mom', 'Money Saving Mom', 'https://moneysavingmom.com/feed', 'COUPON', 'RSS', 1, 30, 'OK'),
  ('feed-gamerpower', 'GamerPower Giveaways', 'https://www.gamerpower.com/api/giveaways', 'FREEBIE', 'JSON_GAMERPOWER', 1, 30, 'OK'),
  ('feed-cheapshark', 'CheapShark PC Deals', 'https://www.cheapshark.com/api/1.0/deals?pageSize=30&steamRating=80&onSale=1', 'COUPON', 'JSON_CHEAPSHARK', 1, 30, 'OK');
