INSERT INTO sales_daily(store_id,product_id,sold_on,quantity,tenant_id)
SELECT store_id,product_id,sold_on,quantity,tenant_id
FROM sales_daily_held_first_day;

INSERT INTO sales_daily_weekday(store_id,product_id,sold_on,quantity,tenant_id)
SELECT store_id,product_id,sold_on,quantity,tenant_id
FROM sales_daily_held_first_day
WHERE true
ON CONFLICT(store_id,product_id,sold_on) DO UPDATE SET quantity=sales_daily_weekday.quantity+excluded.quantity WHERE true;

DROP TABLE sales_daily_held_first_day;
