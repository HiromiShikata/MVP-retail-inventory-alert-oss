CREATE TABLE IF NOT EXISTS sales_daily_held_first_day(
  store_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  sold_on TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  tenant_id TEXT NOT NULL,
  PRIMARY KEY(store_id,product_id,sold_on,tenant_id)
);

INSERT INTO sales_daily_held_first_day(store_id,product_id,sold_on,quantity,tenant_id)
SELECT daily.store_id,daily.product_id,daily.sold_on,daily.quantity,daily.tenant_id
FROM sales_daily AS daily
WHERE NOT EXISTS (SELECT 1 FROM sqlite_master WHERE type='table' AND name='sales_daily_weekday')
  AND daily.sold_on LIKE '____-__-01'
  AND (
    EXISTS (SELECT 1 FROM imports WHERE imports.tenant_id=daily.tenant_id AND imports.kind LIKE '%sales%' AND imports.inserted>0)
    OR EXISTS (SELECT 1 FROM imported_lines WHERE imported_lines.tenant_id=daily.tenant_id AND imported_lines.format LIKE '%-sales')
  );

DELETE FROM sales_daily
WHERE NOT EXISTS (SELECT 1 FROM sqlite_master WHERE type='table' AND name='sales_daily_weekday')
  AND sold_on LIKE '____-__-01'
  AND (
    EXISTS (SELECT 1 FROM imports WHERE imports.tenant_id=sales_daily.tenant_id AND imports.kind LIKE '%sales%' AND imports.inserted>0)
    OR EXISTS (SELECT 1 FROM imported_lines WHERE imported_lines.tenant_id=sales_daily.tenant_id AND imported_lines.format LIKE '%-sales')
  );
