ALTER TABLE products ADD COLUMN net_trend_term TEXT;
CREATE TABLE IF NOT EXISTS net_trend_weekly (product_id TEXT NOT NULL, term TEXT NOT NULL, week_start TEXT NOT NULL, views INTEGER NOT NULL, fetched_at TEXT NOT NULL, PRIMARY KEY (product_id, term, week_start));
CREATE TABLE IF NOT EXISTS net_trend_article (product_id TEXT NOT NULL, term TEXT NOT NULL, article_found INTEGER NOT NULL, checked_at TEXT NOT NULL, PRIMARY KEY (product_id, term));
UPDATE products SET net_trend_term = 'PlayStation 5' WHERE name LIKE '%PS5%';
CREATE TABLE IF NOT EXISTS net_trend_bluesky_weekly (product_id TEXT NOT NULL, term TEXT NOT NULL, week_start TEXT NOT NULL, post_count INTEGER NOT NULL, capped INTEGER NOT NULL DEFAULT 0, fetched_at TEXT NOT NULL, PRIMARY KEY (product_id, term, week_start));
