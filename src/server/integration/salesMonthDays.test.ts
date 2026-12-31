import { env } from "cloudflare:test";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { createDeps } from "../composition";
import { handleApi } from "../adapter/http/router";

type MigrationMap = Record<string, string>;
type MonthDayEntry = [string, string, string];
type MonthDayRow = { month: string; daysJson: string };
type ProductRow = { productId: string; storeId: string; recent4WeeksSales: number };

declare global {
  interface ImportMeta {
    glob: (pattern: string, options: { query: string; import: "default"; eager: true }) => MigrationMap;
  }
}

const migrations = import.meta.glob("../../../migrations/*.sql", { query: "?raw", import: "default", eager: true });
const migration0015 = migrations["../../../migrations/0015_sales_read_model.sql"] ?? "";
const migration0020 = migrations["../../../migrations/0029_sales_month_days.sql"] ?? "";
const migration0032 = migrations["../../../migrations/0032_sales_product_year_weeks.sql"] ?? "";
const database = env.DB;
const tenantId = "T-SALES-MONTH-DAYS";
const otherTenantId = "T-SALES-MONTH-DAYS-OTHER";
const scaleTenantId = "T-SALES-MONTH-DAYS-SCALE";
const productId = "P-SALES-MONTH-DAYS";
const otherProductId = "P-SALES-MONTH-DAYS-OTHER";
const storeId = "S-001";
const otherStoreId = "S-002";
const request = (path: string) => new Request(`https://test.local${path}`);

const applyMigration = async (sql: string) => {
  const statements = sql.split(";").map((value) => value.trim()).filter(Boolean);
  for (let index = 0; index < statements.length; index += 50)
    await database.batch(statements.slice(index, index + 50).map((statement) => database.prepare(statement)));
};

const applyMigrations = async () => {
  for (const sql of Object.entries(migrations).sort(([left], [right]) => left.localeCompare(right)).map(([, value]) => value)) await applyMigration(sql);
};

const monthDaysByMonth = (entries: MonthDayEntry[]) => {
  const grouped = new Map<string, MonthDayEntry[]>();
  for (const entry of entries) grouped.set(entry[1], [...(grouped.get(entry[1]) ?? []), entry]);
  return grouped;
};

describe("sales month days read model", () => {
  const deps = createDeps({ DB: database, ASSETS: { fetch: async () => new Response() } }, tenantId);

  beforeAll(async () => {
    vi.setSystemTime(new Date("2026-12-23T12:00:00.000Z"));
    await applyMigrations();
    await database.batch([
      database.prepare("DELETE FROM alerts WHERE tenant_id=? AND product_id IN (?,?)").bind(tenantId, productId, otherProductId),
      database.prepare("DELETE FROM stock_snapshots WHERE tenant_id=? AND product_id IN (?,?)").bind(tenantId, productId, otherProductId),
      database.prepare("DELETE FROM sales_daily_weekday WHERE tenant_id IN (?,?) AND product_id IN (?,?)").bind(tenantId, otherTenantId, productId, otherProductId),
      database.prepare("DELETE FROM sales_daily WHERE tenant_id IN (?,?) AND product_id IN (?,?)").bind(tenantId, otherTenantId, productId, otherProductId),
      database.prepare("DELETE FROM sales_product_year WHERE tenant_id IN (?,?) AND product_id IN (?,?)").bind(tenantId, otherTenantId, productId, otherProductId),
      database.prepare("DELETE FROM sales_product_year_summary WHERE tenant_id IN (?,?) AND product_id IN (?,?)").bind(tenantId, otherTenantId, productId, otherProductId),
    ]);
    await database.batch([
      database.prepare("INSERT OR REPLACE INTO products(id,name,code,jan,department,condition,price,lead_time_days,safety_stock,target_stock,tenant_id) VALUES(?,?,?,?,?,?,?,?,?,?,?)").bind(productId, "Sales month days product", "C-SALES-MONTH-DAYS", "9780000099001", "book", "new", 1000, 7, 1, 5, tenantId),
      database.prepare("INSERT OR REPLACE INTO products(id,name,code,jan,department,condition,price,lead_time_days,safety_stock,target_stock,tenant_id) VALUES(?,?,?,?,?,?,?,?,?,?,?)").bind(otherProductId, "Other tenant product", "C-SALES-MONTH-DAYS-OTHER", "9780000099002", "book", "new", 1000, 7, 1, 5, otherTenantId),
      database.prepare("INSERT OR REPLACE INTO stock_snapshots(store_id,product_id,on_hand,in_transit,on_order,as_of,tenant_id) VALUES(?,?,?,?,?,?,?)").bind(storeId, productId, 0, 0, 0, "2026-12-23", tenantId),
      database.prepare("INSERT OR REPLACE INTO stock_snapshots(store_id,product_id,on_hand,in_transit,on_order,as_of,tenant_id) VALUES(?,?,?,?,?,?,?)").bind(otherStoreId, otherProductId, 0, 0, 0, "2026-12-23", otherTenantId),
      database.prepare("INSERT OR REPLACE INTO alerts(id,kind,product_id,store_id,status,created_at,tenant_id) VALUES(?,?,?,?,?,?,?)").bind("A-SALES-MONTH-DAYS", "shortage-risk", productId, storeId, "未対応", "2026-12-23T00:00:00.000Z", tenantId),
      database.prepare("INSERT OR REPLACE INTO alerts(id,kind,product_id,store_id,status,created_at,tenant_id) VALUES(?,?,?,?,?,?,?)").bind("A-SALES-MONTH-DAYS-OTHER", "shortage-risk", otherProductId, otherStoreId, "未対応", "2026-12-23T00:00:00.000Z", otherTenantId),
      database.prepare("INSERT INTO sales_daily_weekday(store_id,product_id,sold_on,quantity,tenant_id) VALUES(?,?,?,?,?)").bind(storeId, productId, "2026-12-01", 1, tenantId),
      database.prepare("INSERT INTO sales_daily_weekday(store_id,product_id,sold_on,quantity,tenant_id) VALUES(?,?,?,?,?)").bind(storeId, productId, "2026-12-10", 2, tenantId),
      database.prepare("INSERT INTO sales_daily_weekday(store_id,product_id,sold_on,quantity,tenant_id) VALUES(?,?,?,?,?)").bind(storeId, productId, "2026-12-20", 3, tenantId),
      database.prepare("INSERT INTO sales_daily_weekday(store_id,product_id,sold_on,quantity,tenant_id) VALUES(?,?,?,?,?)").bind(otherStoreId, otherProductId, "2026-12-20", 99, otherTenantId),
    ]);
    await database.batch([
      database.prepare("INSERT INTO sales_product_year SELECT product_id,substr(sold_on,1,4),tenant_id,SUM(quantity),json_group_array(json_object('storeId',store_id,'productId',product_id,'soldOn',sold_on,'quantity',quantity) ORDER BY rowid) FROM sales_daily_weekday WHERE tenant_id=? AND product_id=? GROUP BY product_id,substr(sold_on,1,4),tenant_id").bind(tenantId, productId),
      database.prepare("INSERT INTO sales_product_year SELECT product_id,substr(sold_on,1,4),tenant_id,SUM(quantity),json_group_array(json_object('storeId',store_id,'productId',product_id,'soldOn',sold_on,'quantity',quantity) ORDER BY rowid) FROM sales_daily_weekday WHERE tenant_id=? AND product_id=? GROUP BY product_id,substr(sold_on,1,4),tenant_id").bind(otherTenantId, otherProductId),
    ]);
    await applyMigration(migration0015);
    await applyMigration(migration0020);
    await applyMigration(migration0032);
  });

  it("reports the last 28 days through alerts after add and change upserts", async () => {
    const invokeAlerts = async () => {
      const response = await handleApi(request("/api/alerts"), deps, undefined, true, false, true);
      expect(response.status).toBe(200);
      return (await response.json() as Array<{ productId: string; recent4WeeksSales: number }>).find((alert) => alert.productId === productId);
    };
    expect((await invokeAlerts())?.recent4WeeksSales).toBe(6);
    await deps.sales.upsert({ storeId, productId, soldOn: "2026-12-15", quantity: 4 });
    expect((await invokeAlerts())?.recent4WeeksSales).toBe(10);
    await deps.sales.upsert({ storeId, productId, soldOn: "2026-12-20", quantity: 7 });
    expect((await invokeAlerts())?.recent4WeeksSales).toBe(14);
  });

  it("backfills and maintains month rows grouped from year summary days", async () => {
    const summary = await database.prepare("SELECT days_json AS daysJson FROM sales_product_year_summary WHERE tenant_id=? AND product_id=? AND year=?").bind(tenantId, productId, "2026").first<{ daysJson: string }>();
    const entries = JSON.parse(summary?.daysJson ?? "[]") as MonthDayEntry[];
    await database.prepare("DELETE FROM sales_product_month_days WHERE tenant_id=? AND product_id=?").bind(tenantId, productId).run();
    await applyMigration(migration0020);
    await applyMigration(migration0032);
    const backfilled = (await database.prepare("SELECT month,days_json AS daysJson FROM sales_product_month_days WHERE tenant_id=? AND product_id=? ORDER BY month").bind(tenantId, productId).all<{ month: string; daysJson: string }>()).results;
    expect(backfilled.map((row: MonthDayRow) => [row.month, JSON.parse(row.daysJson)])).toEqual([...monthDaysByMonth(entries)].map(([month, monthEntries]) => [month, monthEntries]));
    await deps.sales.upsert({ storeId, productId, soldOn: "2026-12-20", quantity: 8 });
    const updated = await database.prepare("SELECT month,days_json AS daysJson FROM sales_product_month_days WHERE tenant_id=? AND product_id=? ORDER BY month").bind(tenantId, productId).all<{ month: string; daysJson: string }>();
    const updatedSummary = await database.prepare("SELECT days_json AS daysJson FROM sales_product_year_summary WHERE tenant_id=? AND product_id=? AND year=?").bind(tenantId, productId, "2026").first<{ daysJson: string }>();
    expect(updated.results.map((row: MonthDayRow) => [row.month, JSON.parse(row.daysJson)])).toEqual([...monthDaysByMonth(JSON.parse(updatedSummary?.daysJson ?? "[]") as MonthDayEntry[])].map(([month, monthEntries]) => [month, monthEntries]));
  });

  it("does not return another tenant's month rows", async () => {
    const rows = await database.prepare("SELECT product_id AS productId FROM sales_product_month_days WHERE tenant_id=?").bind(tenantId).all<{ productId: string }>();
    expect(rows.results.some((row: { productId: string }) => row.productId === otherProductId)).toBe(false);
    const otherRows = await database.prepare("SELECT product_id AS productId FROM sales_product_month_days WHERE tenant_id=?").bind(otherTenantId).all<{ productId: string }>();
    expect(otherRows.results.every((row: { productId: string }) => row.productId === otherProductId)).toBe(true);
  });

  it("serves recent sales for 120 products without exceeding D1 query parameters", async () => {
    const productIds = Array.from({ length: 120 }, (_, index) => `P-SALES-MONTH-DAYS-SCALE-${index + 1}`);
    const saleDate = "2026-12-22";
    const statements = productIds.flatMap((id, index) => {
      const quantity = index + 1;
      const alertId = `A-SALES-MONTH-DAYS-SCALE-${index + 1}`;
      return [
        database.prepare("INSERT OR REPLACE INTO products(id,name,code,jan,department,condition,price,lead_time_days,safety_stock,target_stock,tenant_id) VALUES(?,?,?,?,?,?,?,?,?,?,?)").bind(id, `Sales month days scale ${index + 1}`, `C-SALES-MONTH-DAYS-SCALE-${index + 1}`, `97800000${String(index + 1).padStart(4, "0")}`, "book", "new", 1000, 7, 1, 5, scaleTenantId),
        database.prepare("INSERT OR REPLACE INTO stock_snapshots(store_id,product_id,on_hand,in_transit,on_order,as_of,tenant_id) VALUES(?,?,?,?,?,?,?)").bind(storeId, id, 0, 0, 0, "2026-12-23", scaleTenantId),
        database.prepare("INSERT OR REPLACE INTO alerts(id,kind,product_id,store_id,status,created_at,tenant_id) VALUES(?,?,?,?,?,?,?)").bind(alertId, "shortage-risk", id, storeId, "未対応", "2026-12-23T00:00:00.000Z", scaleTenantId),
        database.prepare("INSERT OR REPLACE INTO sales_daily(store_id,product_id,sold_on,quantity,tenant_id) VALUES(?,?,?,?,?)").bind(storeId, id, saleDate, quantity, scaleTenantId),
        database.prepare("INSERT OR REPLACE INTO sales_daily_weekday(store_id,product_id,sold_on,quantity,tenant_id) VALUES(?,?,?,?,?)").bind(storeId, id, saleDate, quantity, scaleTenantId),
      ];
    });
    for (let index = 0; index < statements.length; index += 50) await database.batch(statements.slice(index, index + 50));
    await database.prepare("INSERT OR REPLACE INTO sales_product_year SELECT product_id,substr(sold_on,1,4),tenant_id,SUM(quantity),json_group_array(json_object('storeId',store_id,'productId',product_id,'soldOn',sold_on,'quantity',quantity) ORDER BY rowid) FROM sales_daily_weekday WHERE tenant_id=? GROUP BY product_id,substr(sold_on,1,4),tenant_id").bind(scaleTenantId).run();
    await applyMigration(migration0015);
    await applyMigration(migration0020);
    await applyMigration(migration0032);

    const expectedRows = (await database.prepare("SELECT product_id AS productId, store_id AS storeId, SUM(quantity) AS recent4WeeksSales FROM sales_daily WHERE tenant_id=? AND sold_on BETWEEN ? AND ? GROUP BY product_id, store_id").bind(scaleTenantId, "2026-11-25", "2026-12-23").all<ProductRow>()).results;
    const response = await handleApi(request("/api/alerts"), createDeps({ DB: database, ASSETS: { fetch: async () => new Response() } }, scaleTenantId), undefined, true, false, true);
    expect(response.status).toBe(200);
    const alerts = await response.json() as ProductRow[];
    expect(alerts).toHaveLength(productIds.length * 2);
    expect(new Set(alerts.map(({ productId }) => productId))).toEqual(new Set(productIds));
    const expectedSales = new Map(expectedRows.map(({ productId, storeId, recent4WeeksSales }: ProductRow) => [`${productId}:${storeId}`, recent4WeeksSales]));
    expect(alerts.every(({ productId, storeId, recent4WeeksSales }) => recent4WeeksSales === expectedSales.get(`${productId}:${storeId}`))).toBe(true);
  });
});
