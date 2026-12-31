CREATE TABLE IF NOT EXISTS sales_monthly_amount (
  tenant_id TEXT NOT NULL,
  store_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  period TEXT NOT NULL,
  amount REAL NOT NULL,
  unit TEXT NOT NULL CHECK(unit IN ('yen','million_yen')),
  PRIMARY KEY (tenant_id, store_id, product_id, period)
);

CREATE TABLE IF NOT EXISTS product_sources (
  tenant_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  source TEXT NOT NULL,
  source_code TEXT NOT NULL,
  unit TEXT NOT NULL CHECK(unit IN ('yen','million_yen')),
  PRIMARY KEY (tenant_id, product_id)
);
