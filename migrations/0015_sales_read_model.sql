CREATE TABLE IF NOT EXISTS sales_product_year_summary (
  product_id TEXT NOT NULL,
  year TEXT NOT NULL,
  tenant_id TEXT NOT NULL,
  monthly_json TEXT NOT NULL,
  days_json TEXT NOT NULL,
  PRIMARY KEY (product_id, year, tenant_id)
);

WITH daily AS (
  SELECT sales_product_year.product_id,sales_product_year.year,sales_product_year.tenant_id,
    json_extract(sales_json.value,'$.storeId') AS store_id,
    json_extract(sales_json.value,'$.soldOn') AS sold_on,
    json_extract(sales_json.value,'$.quantity') AS quantity,
    sales_json.key AS row_order
  FROM sales_product_year,json_each(sales_product_year.daily_json) AS sales_json
), store_month AS (
  SELECT product_id,year,tenant_id,store_id,substr(sold_on,1,7) AS month,SUM(quantity) AS total,
    group_concat(substr(sold_on,9,2) || ':' || quantity ORDER BY row_order) AS days,
    MIN(row_order) AS first_order
  FROM daily
  GROUP BY product_id,year,tenant_id,store_id,substr(sold_on,1,7)
), ordered_store_month AS (
  SELECT * FROM store_month ORDER BY first_order
)
INSERT OR REPLACE INTO sales_product_year_summary(product_id,year,tenant_id,monthly_json,days_json)
SELECT product_id,year,tenant_id,json_group_array(json_array(store_id,month,total)),json_group_array(json_array(store_id,month,days))
FROM ordered_store_month
GROUP BY product_id,year,tenant_id;

DELETE FROM sales_product_year_summary
WHERE NOT EXISTS (
  SELECT 1 FROM sales_product_year
  WHERE sales_product_year.product_id = sales_product_year_summary.product_id
    AND sales_product_year.year = sales_product_year_summary.year
    AND sales_product_year.tenant_id = sales_product_year_summary.tenant_id
);
