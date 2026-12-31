CREATE TABLE IF NOT EXISTS purchase_receipts (tenant_id TEXT NOT NULL, id TEXT NOT NULL, store_id TEXT NOT NULL, product_id TEXT NOT NULL, ordered_on TEXT, received_on TEXT NOT NULL, quantity INTEGER NOT NULL, supplier_name TEXT, PRIMARY KEY (tenant_id, id));
CREATE INDEX IF NOT EXISTS purchase_receipts_tenant_store_product_idx ON purchase_receipts (tenant_id, store_id, product_id);
