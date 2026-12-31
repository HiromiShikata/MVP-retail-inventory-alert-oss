ALTER TABLE products ADD COLUMN returnable INTEGER NOT NULL DEFAULT 0;
ALTER TABLE products ADD COLUMN return_deadline TEXT;
UPDATE products SET returnable=1,return_deadline='2026-12-25',trade_term='新刊委託' WHERE id='P-001';
