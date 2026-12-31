CREATE TABLE IF NOT EXISTS stock_import_lines (
  tenant_id TEXT NOT NULL,
  store_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  as_of TEXT NOT NULL,
  on_hand INTEGER NOT NULL,
  in_transit INTEGER NOT NULL,
  on_order INTEGER NOT NULL,
  backfilled INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (tenant_id, store_id, product_id, as_of)
);
INSERT OR IGNORE INTO stock_import_lines(tenant_id,store_id,product_id,as_of,on_hand,in_transit,on_order,backfilled)
SELECT tenant_id,store_id,product_id,stock_date,on_hand,0,0,1 FROM stock_daily;
