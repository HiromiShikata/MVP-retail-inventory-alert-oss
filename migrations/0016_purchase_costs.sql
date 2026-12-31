CREATE TABLE IF NOT EXISTS purchase_costs (
  tenant_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  unit_cost REAL NOT NULL,
  arrived_on TEXT NOT NULL,
  PRIMARY KEY (tenant_id, product_id)
);

CREATE TABLE IF NOT EXISTS purchase_cost_rebuilds (
  tenant_id TEXT PRIMARY KEY,
  rebuilt_at TEXT NOT NULL
);
