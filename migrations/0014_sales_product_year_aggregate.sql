-- One row per product, tenant and year: that year's weekday sales rows as JSON. The adapter rebuilds the row of the written product and year after every sales_daily write.
CREATE TABLE IF NOT EXISTS sales_product_year (
  product_id TEXT NOT NULL,
  year TEXT NOT NULL,
  tenant_id TEXT NOT NULL,
  quantity_total INTEGER NOT NULL,
  daily_json TEXT NOT NULL,
  PRIMARY KEY (product_id, year, tenant_id)
);

INSERT OR REPLACE INTO sales_product_year (product_id, year, tenant_id, quantity_total, daily_json)
SELECT product_id, substr(sold_on, 1, 4), tenant_id, SUM(quantity),
  json_group_array(json_object('storeId', store_id, 'productId', product_id, 'soldOn', sold_on, 'quantity', quantity) ORDER BY rowid)
FROM sales_daily_weekday GROUP BY product_id, substr(sold_on, 1, 4), tenant_id;


CREATE INDEX IF NOT EXISTS sales_daily_weekday_tenant_product_sold_on_idx ON sales_daily_weekday(tenant_id, product_id, sold_on);
