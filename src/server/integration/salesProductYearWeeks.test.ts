import { env } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { handleApi } from "../adapter/http/router";
import { createDeps } from "../composition";

type MigrationMap = Record<string, string>;
type AlertRead = { productId: string; recent4WeeksSales: number; previous4WeeksSales: number };
type ForecastRead = { forecast: { annualDaily: number; regularDaily: number | null; correctedDaily: number | null } };

declare global {
  interface ImportMeta {
    glob: (pattern: string, options: { query: string; import: "default"; eager: true }) => MigrationMap;
  }
}

const migrations = import.meta.glob("../../../migrations/*.sql", { query: "?raw", import: "default", eager: true });
const database = env.DB;
const asOf = "2026-12-21";
const importedTenantId = "T-WEEKS-IMPORTED";
const legacyTenantId = "T-WEEKS-LEGACY";
const importedStoreId = "S-WEEKS-IMPORTED";
const legacyStoreId = "S-WEEKS-LEGACY";
const importedProductId = "P-WEEKS-IMPORTED";
const legacyProductId = "P-WEEKS-LEGACY";
const importedJan = "4900000000101";
const legacyJan = "4900000000102";
const request = (path: string, init?: RequestInit) => new Request(`https://test.local${path}`, init);

const applyMigration = async (sql: string) => {
  const statements = sql.split(";").map((value) => value.trim()).filter(Boolean);
  for (let index = 0; index < statements.length; index += 50)
    await database.batch(statements.slice(index, index + 50).map((statement) => database.prepare(statement)));
};

const applyMigrations = async (includeWeeklyReadModel: boolean) => {
  for (const [path, sql] of Object.entries(migrations).sort(([left], [right]) => left.localeCompare(right))) {
    if (!includeWeeklyReadModel && path.endsWith("0032_sales_product_year_weeks.sql")) continue;
    await applyMigration(sql);
  }
};

const seedCatalog = async () => {
  await database.batch([
    database.prepare("INSERT OR REPLACE INTO tenants(id,name,created_at) VALUES(?,?,?)").bind(importedTenantId, importedTenantId, asOf),
    database.prepare("INSERT OR REPLACE INTO tenants(id,name,created_at) VALUES(?,?,?)").bind(legacyTenantId, legacyTenantId, asOf),
    database.prepare("INSERT OR REPLACE INTO stores(id,name,code,tenant_id) VALUES(?,?,?,?)").bind(importedStoreId, importedStoreId, importedStoreId, importedTenantId),
    database.prepare("INSERT OR REPLACE INTO stores(id,name,code,tenant_id) VALUES(?,?,?,?)").bind(legacyStoreId, legacyStoreId, legacyStoreId, legacyTenantId),
    database.prepare("INSERT OR REPLACE INTO products(id,name,code,jan,department,condition,price,lead_time_days,safety_stock,target_stock,tenant_id) VALUES(?,?,?,?,?,?,?,?,?,?,?)").bind(importedProductId, importedProductId, "C-WEEKS-IMPORTED", importedJan, "book", "new", 100, 7, 1, 5, importedTenantId),
    database.prepare("INSERT OR REPLACE INTO products(id,name,code,jan,department,condition,price,lead_time_days,safety_stock,target_stock,tenant_id) VALUES(?,?,?,?,?,?,?,?,?,?,?)").bind(legacyProductId, legacyProductId, "C-WEEKS-LEGACY", legacyJan, "book", "new", 100, 7, 1, 5, legacyTenantId),
    database.prepare("INSERT OR REPLACE INTO stock_snapshots(store_id,product_id,on_hand,in_transit,on_order,as_of,tenant_id) VALUES(?,?,?,?,?,?,?)").bind(importedStoreId, importedProductId, 0, 0, 0, asOf, importedTenantId),
    database.prepare("INSERT OR REPLACE INTO stock_snapshots(store_id,product_id,on_hand,in_transit,on_order,as_of,tenant_id) VALUES(?,?,?,?,?,?,?)").bind(legacyStoreId, legacyProductId, 0, 0, 0, asOf, legacyTenantId),
    database.prepare("INSERT OR REPLACE INTO alerts(id,kind,product_id,store_id,status,created_at,tenant_id) VALUES(?,?,?,?,?,?,?)").bind("A-WEEKS-IMPORTED", "shortage-risk", importedProductId, importedStoreId, "未対応", `${asOf}T00:00:00.000Z`, importedTenantId),
    database.prepare("INSERT OR REPLACE INTO alerts(id,kind,product_id,store_id,status,created_at,tenant_id) VALUES(?,?,?,?,?,?,?)").bind("A-WEEKS-LEGACY", "shortage-risk", legacyProductId, legacyStoreId, "未対応", `${asOf}T00:00:00.000Z`, legacyTenantId),
  ]);
};

const importSale = async (tenantId: string, storeId: string, jan: string, productId: string, transactionId: string, quantity: number) => {
  const csv = [
    "取引明細ID,取引日時,店舗コード,商品コード,商品名,部門名,数量,販売単価,値引き後計",
    `${transactionId},2026/12/15 09:00:00,${storeId},${jan},${productId},本,${quantity},100,${quantity * 100}`,
  ].join("\n");
  const response = await handleApi(request("/api/imports", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind: "sales", csv }) }), createDeps({ DB: database, ASSETS: { fetch: async () => new Response() } }, tenantId), undefined, true, false, true);
  expect(response.status).toBe(200);
};

const readAlert = async (tenantId: string, productId: string) => {
  const response = await handleApi(request(`/api/alerts?asOf=${asOf}`), createDeps({ DB: database, ASSETS: { fetch: async () => new Response() } }, tenantId), undefined, true, false, true);
  expect(response.status).toBe(200);
  return (await response.json() as AlertRead[]).find((alert) => alert.productId === productId)!;
};

const readForecast = async (tenantId: string, productId: string) => {
  const response = await handleApi(request(`/api/products/${productId}/demand-forecast?asOf=${asOf}`), createDeps({ DB: database, ASSETS: { fetch: async () => new Response() } }, tenantId), undefined, true, false, true);
  expect(response.status).toBe(200);
  return await response.json() as ForecastRead;
};

describe("sales product year weeks read model", () => {
  beforeAll(async () => {
    await applyMigrations(false);
    await seedCatalog();
    await database.batch([
      database.prepare("INSERT INTO sales_daily(store_id,product_id,sold_on,quantity,amount,tenant_id) VALUES(?,?,?,?,?,?)").bind(legacyStoreId, legacyProductId, "2026-12-15", 7, 700, legacyTenantId),
      database.prepare("INSERT INTO sales_daily_weekday(store_id,product_id,sold_on,quantity,tenant_id) VALUES(?,?,?,?,?)").bind(legacyStoreId, legacyProductId, "2026-12-15", 7, legacyTenantId),
      database.prepare("INSERT INTO sales_product_year(product_id,year,tenant_id,quantity_total,daily_json) VALUES(?,?,?,?,?)").bind(legacyProductId, "2026", legacyTenantId, 7, JSON.stringify([{ storeId: legacyStoreId, productId: legacyProductId, soldOn: "2026-12-15", quantity: 7, amount: 700 }])),
    ]);
    await applyMigration(migrations["../../../migrations/0032_sales_product_year_weeks.sql"]!);
  });

  it("updates alerts and the product demand forecast for imported sale lines and repository replacements", async () => {
    await importSale(importedTenantId, importedStoreId, importedJan, importedProductId, "TX-WEEKS-001", 2);
    const firstAlert = await readAlert(importedTenantId, importedProductId);
    const firstForecast = await readForecast(importedTenantId, importedProductId);
    await importSale(importedTenantId, importedStoreId, importedJan, importedProductId, "TX-WEEKS-001", 7);
    const duplicateAlert = await readAlert(importedTenantId, importedProductId);
    const duplicateForecast = await readForecast(importedTenantId, importedProductId);
    expect(firstAlert.recent4WeeksSales).toBe(2);
    expect(duplicateAlert.recent4WeeksSales).toBe(2);
    expect(duplicateForecast.forecast.annualDaily).toBe(firstForecast.forecast.annualDaily);
    expect(duplicateForecast.forecast.regularDaily).toBe(firstForecast.forecast.regularDaily);

    await importSale(importedTenantId, importedStoreId, importedJan, importedProductId, "TX-WEEKS-002", 7);
    const addedAlert = await readAlert(importedTenantId, importedProductId);
    const addedForecast = await readForecast(importedTenantId, importedProductId);
    expect(addedAlert.recent4WeeksSales).toBe(9);
    expect(addedForecast.forecast.annualDaily).toBeGreaterThan(firstForecast.forecast.annualDaily);
    expect(addedForecast.forecast.regularDaily).toBeGreaterThan(firstForecast.forecast.regularDaily!);

    await createDeps({ DB: database, ASSETS: { fetch: async () => new Response() } }, importedTenantId).sales.upsert({
      storeId: importedStoreId,
      productId: importedProductId,
      soldOn: "2026-12-15",
      quantity: 7,
      amount: null,
    });
    const replacedAlert = await readAlert(importedTenantId, importedProductId);
    const replacedForecast = await readForecast(importedTenantId, importedProductId);
    expect(replacedAlert.recent4WeeksSales).toBe(7);
    expect(replacedForecast.forecast.annualDaily).toBeLessThan(addedForecast.forecast.annualDaily);
    expect(replacedForecast.forecast.regularDaily).toBeLessThan(addedForecast.forecast.regularDaily!);
  });

  it("matches migrated legacy sales with the same sale imported after the weekly read model exists", async () => {
    await database.batch([
      database.prepare("DELETE FROM sales_daily WHERE tenant_id=? AND product_id=?").bind(importedTenantId, importedProductId),
      database.prepare("DELETE FROM sales_daily_weekday WHERE tenant_id=? AND product_id=?").bind(importedTenantId, importedProductId),
      database.prepare("DELETE FROM sales_product_year WHERE tenant_id=? AND product_id=?").bind(importedTenantId, importedProductId),
      database.prepare("DELETE FROM sales_product_year_weeks WHERE tenant_id=? AND product_id=?").bind(importedTenantId, importedProductId),
    ]);
    await importSale(importedTenantId, importedStoreId, importedJan, importedProductId, "TX-WEEKS-002", 7);
    const legacyAlert = await readAlert(legacyTenantId, legacyProductId);
    const importedAlert = await readAlert(importedTenantId, importedProductId);
    const legacyForecast = await readForecast(legacyTenantId, legacyProductId);
    const importedForecast = await readForecast(importedTenantId, importedProductId);
    expect(importedAlert.recent4WeeksSales).toBe(legacyAlert.recent4WeeksSales);
    expect(importedAlert.previous4WeeksSales).toBe(legacyAlert.previous4WeeksSales);
    expect(importedForecast.forecast.annualDaily).toBe(legacyForecast.forecast.annualDaily);
    expect(importedForecast.forecast.regularDaily).toBe(legacyForecast.forecast.regularDaily);
    expect(importedForecast.forecast.correctedDaily).toBe(legacyForecast.forecast.correctedDaily);
  });
});
