CREATE TABLE IF NOT EXISTS sales_product_year_weeks (
  tenant_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  year TEXT NOT NULL,
  source_quantity_total INTEGER NOT NULL,
  source_daily_json_length INTEGER NOT NULL,
  weeks_json TEXT NOT NULL,
  window_weeks_json TEXT,
  PRIMARY KEY (tenant_id, product_id, year)
);

WITH daily AS (
  SELECT sales_product_year.tenant_id,sales_product_year.product_id,sales_product_year.year,
    json_extract(sales_json.value,'$.storeId') store_id,
    json_extract(sales_json.value,'$.soldOn') sold_on,
    json_extract(sales_json.value,'$.quantity') quantity,
    json_extract(sales_json.value,'$.amount') amount
  FROM sales_product_year,json_each(sales_product_year.daily_json) sales_json
), grouped AS (
  SELECT tenant_id,product_id,year,store_id,sold_on,
    date(sold_on,'-'||((CAST(strftime('%w',sold_on) AS INTEGER)+6)%7)||' days') week_start,
    CAST(strftime('%w',sold_on) AS INTEGER) day_of_week,quantity,amount
  FROM daily
), weekly AS (
  SELECT tenant_id,product_id,year,store_id,week_start,
    CAST((julianday(week_start)-julianday(date(year||'-01-01','-'||((CAST(strftime('%w',year||'-01-01') AS INTEGER)+6)%7)||' days')))/7 AS INTEGER) week_offset,
    SUM(quantity) quantity_total,
    (CAST(strftime('%w',MIN(sold_on)) AS INTEGER)+6)%7 first_day_index,
    SUM(CASE WHEN substr(sold_on,1,7)>substr(week_start,1,7) THEN quantity ELSE 0 END) next_month_quantity,
    (CAST(strftime('%w',MIN(CASE WHEN substr(sold_on,1,7)>substr(week_start,1,7) THEN sold_on END)) AS INTEGER)+6)%7 next_month_first_day_index,
    json_array(MAX(CASE WHEN day_of_week=1 THEN quantity END),MAX(CASE WHEN day_of_week=2 THEN quantity END),MAX(CASE WHEN day_of_week=3 THEN quantity END),MAX(CASE WHEN day_of_week=4 THEN quantity END),MAX(CASE WHEN day_of_week=5 THEN quantity END),MAX(CASE WHEN day_of_week=6 THEN quantity END),MAX(CASE WHEN day_of_week=0 THEN quantity END)) quantities,
    json_array(MAX(CASE WHEN day_of_week=1 THEN amount END),MAX(CASE WHEN day_of_week=2 THEN amount END),MAX(CASE WHEN day_of_week=3 THEN amount END),MAX(CASE WHEN day_of_week=4 THEN amount END),MAX(CASE WHEN day_of_week=5 THEN amount END),MAX(CASE WHEN day_of_week=6 THEN amount END),MAX(CASE WHEN day_of_week=0 THEN amount END)) amounts
  FROM grouped
  GROUP BY tenant_id,product_id,year,store_id,week_start
), store_weeks AS (
  SELECT tenant_id,product_id,year,store_id,
    json_group_array(json(CASE WHEN amounts='[null,null,null,null,null,null,null]' THEN json_array(week_offset,json(quantities),json_array(quantity_total,first_day_index,next_month_quantity,next_month_first_day_index)) ELSE json_array(week_offset,json(quantities),json(amounts),json_array(quantity_total,first_day_index,next_month_quantity,next_month_first_day_index)) END) ORDER BY week_start) weeks_json,
    json_group_array(json(CASE WHEN amounts='[null,null,null,null,null,null,null]' THEN CASE WHEN next_month_quantity=0 AND next_month_first_day_index IS NULL THEN CASE WHEN first_day_index=0 THEN json_array(week_offset,CASE WHEN quantity_total=CAST(quantity_total AS INTEGER) THEN CAST(quantity_total AS INTEGER) ELSE quantity_total END) ELSE json_array(week_offset,CASE WHEN quantity_total=CAST(quantity_total AS INTEGER) THEN CAST(quantity_total AS INTEGER) ELSE quantity_total END,first_day_index) END ELSE json_array(week_offset,CASE WHEN quantity_total=CAST(quantity_total AS INTEGER) THEN CAST(quantity_total AS INTEGER) ELSE quantity_total END,first_day_index,next_month_quantity,next_month_first_day_index) END ELSE json_array(week_offset,json(quantities),json(amounts),json_array(quantity_total,first_day_index,next_month_quantity,next_month_first_day_index)) END) ORDER BY week_start) summaries_json,
    json_group_object(week_offset,json(CASE WHEN amounts='[null,null,null,null,null,null,null]' THEN json_array(week_offset,json(quantities),json_array(quantity_total,first_day_index,next_month_quantity,next_month_first_day_index)) ELSE json_array(week_offset,json(quantities),json(amounts),json_array(quantity_total,first_day_index,next_month_quantity,next_month_first_day_index)) END) ORDER BY week_start) boundaries_json
  FROM weekly
  GROUP BY tenant_id,product_id,year,store_id
)
INSERT OR REPLACE INTO sales_product_year_weeks(tenant_id,product_id,year,source_quantity_total,source_daily_json_length,weeks_json,window_weeks_json)
SELECT store_weeks.tenant_id,store_weeks.product_id,store_weeks.year,source.quantity_total,LENGTH(source.daily_json),json_group_array(json_array(store_weeks.store_id,json(store_weeks.weeks_json)) ORDER BY store_weeks.store_id),json_group_array(json_array(store_weeks.store_id,json(store_weeks.summaries_json),json(store_weeks.boundaries_json)) ORDER BY store_weeks.store_id)
FROM store_weeks JOIN sales_product_year source ON source.tenant_id=store_weeks.tenant_id AND source.product_id=store_weeks.product_id AND source.year=store_weeks.year
GROUP BY store_weeks.tenant_id,store_weeks.product_id,store_weeks.year;
