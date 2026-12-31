ALTER TABLE products ADD COLUMN trade_term TEXT;
ALTER TABLE products ADD COLUMN market_price INTEGER;
ALTER TABLE products ADD COLUMN market_source TEXT;
ALTER TABLE products ADD COLUMN market_date TEXT;
UPDATE products SET trade_term='中古買取',price=4400,market_price=3500,market_source='中古相場（社内参照）',market_date='2026-12-01' WHERE id='P-003';
UPDATE products SET trade_term='中古買取',price=3600,market_price=3500,market_source='中古相場（社内参照）',market_date='2026-12-01' WHERE id='P-007';
