-- Keep the imported monthly history in sales_daily and build the daily read model beside it.
-- Weights per weekday, times 10: Monday to Thursday 10, Friday 12, Saturday 16, Sunday 15.
-- Each day gets floor(total * weight / month weight sum), and the remainder units go to the days with the largest remainders (ties: earlier day).
-- Each month total stays exact. An existing row on the same key keeps its quantity, and the spread quantity is added to it.
CREATE TABLE IF NOT EXISTS sales_daily_weekday(
  store_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  sold_on TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  tenant_id TEXT NOT NULL,
  PRIMARY KEY(store_id,product_id,sold_on)
);

CREATE INDEX IF NOT EXISTS sales_daily_weekday_product_tenant_store_idx ON sales_daily_weekday(product_id,tenant_id,store_id);
CREATE INDEX IF NOT EXISTS sales_daily_weekday_store_tenant_product_idx ON sales_daily_weekday(store_id,tenant_id,product_id);
CREATE INDEX IF NOT EXISTS sales_daily_weekday_tenant_product_sold_on_idx ON sales_daily_weekday(tenant_id,product_id,sold_on);

INSERT INTO sales_daily_weekday(store_id,product_id,sold_on,quantity,tenant_id)
SELECT store_id,product_id,sold_on,quantity,tenant_id
FROM sales_daily
WHERE sold_on NOT LIKE '____-__-01';

WITH RECURSIVE
  day_numbers(day_number) AS (
    SELECT 1
    UNION ALL
    SELECT day_number + 1 FROM day_numbers WHERE day_number < 31
  ),
  monthly_totals AS (
    SELECT store_id,product_id,tenant_id,substr(sold_on,1,7) AS month,SUM(quantity) AS total
    FROM sales_daily
    WHERE sold_on LIKE '____-__-01'
    GROUP BY store_id,product_id,tenant_id,substr(sold_on,1,7)
  ),
  month_days AS (
    SELECT totals.store_id,totals.product_id,totals.tenant_id,totals.month,totals.total,
      date(totals.month || '-01','+' || (day_numbers.day_number - 1) || ' day') AS sold_on
    FROM monthly_totals AS totals
    CROSS JOIN day_numbers
    WHERE day_numbers.day_number <= CAST(strftime('%d',date(totals.month || '-01','+1 month','-1 day')) AS INTEGER)
  ),
  weighted_days AS (
    SELECT store_id,product_id,tenant_id,month,total,sold_on,
      CASE CAST(strftime('%w',sold_on) AS INTEGER) WHEN 5 THEN 12 WHEN 6 THEN 16 WHEN 0 THEN 15 ELSE 10 END AS weight
    FROM month_days
  ),
  shares AS (
    SELECT store_id,product_id,tenant_id,month,total,sold_on,
      (total * weight) / SUM(weight) OVER (PARTITION BY store_id,product_id,tenant_id,month) AS base_quantity,
      (total * weight) % SUM(weight) OVER (PARTITION BY store_id,product_id,tenant_id,month) AS remainder
    FROM weighted_days
  ),
  ranked_days AS (
    SELECT store_id,product_id,tenant_id,sold_on,base_quantity,remainder,
      total - SUM(base_quantity) OVER (PARTITION BY store_id,product_id,tenant_id,month) AS extra_units,
      ROW_NUMBER() OVER (PARTITION BY store_id,product_id,tenant_id,month ORDER BY remainder DESC,sold_on ASC) AS remainder_rank
    FROM shares
  )
INSERT INTO sales_daily_weekday(store_id,product_id,sold_on,quantity,tenant_id)
SELECT store_id,product_id,sold_on,
  base_quantity + CASE WHEN remainder_rank <= extra_units THEN 1 ELSE 0 END,
  tenant_id
FROM ranked_days
WHERE true
ON CONFLICT(store_id,product_id,sold_on) DO UPDATE SET quantity=sales_daily_weekday.quantity+excluded.quantity;
