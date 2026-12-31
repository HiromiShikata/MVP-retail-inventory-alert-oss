CREATE TABLE IF NOT EXISTS sales_product_month_days (
  tenant_id TEXT NOT NULL,
  month TEXT NOT NULL,
  product_id TEXT NOT NULL,
  days_json TEXT NOT NULL,
  PRIMARY KEY (tenant_id, month, product_id)
) WITHOUT ROWID;

DELETE FROM sales_product_month_days;

INSERT INTO sales_product_month_days (tenant_id, month, product_id, days_json)
SELECT summary.tenant_id, json_extract(day.value, '$[1]'), summary.product_id, json_group_array(json(day.value) ORDER BY day.key)
FROM sales_product_year_summary AS summary, json_each(summary.days_json) AS day
GROUP BY summary.tenant_id, json_extract(day.value, '$[1]'), summary.product_id;
