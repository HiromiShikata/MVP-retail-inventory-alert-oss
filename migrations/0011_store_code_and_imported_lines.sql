ALTER TABLE stores ADD COLUMN code TEXT;
UPDATE stores SET code = id WHERE code IS NULL;
CREATE TABLE IF NOT EXISTS imported_lines(tenant_id TEXT, source_key TEXT NOT NULL, format TEXT NOT NULL, imported_at TEXT NOT NULL, PRIMARY KEY(tenant_id, source_key));
