import { env } from "cloudflare:test";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { handleApi } from "../adapter/http/router";
import { createDeps } from "../composition";
import { seedFictionalTrendFixture } from "./fictionalTrendFixture";

type MigrationMap = Record<string, string>;
declare global { interface ImportMeta { glob: (pattern: string, options: { query: string; import: "default"; eager: true }) => MigrationMap } }

const migrations = import.meta.glob("../../../migrations/*.sql", { query: "?raw", import: "default", eager: true });
const database = env.DB;
const workerEnv = { DB: database, ASSETS: { fetch: async () => new Response() }, DEMAND_FORECAST_ENABLED: "true" };
const tenantId = "T-IMPORT-API-OVERWRITE";
const storeId = "S-IMPORT-API-OVERWRITE";
const productId = "P-IMPORT-API-OVERWRITE";
const asOf = "2026-12-21";
const request = (path: string, init?: RequestInit) => new Request(`https://test.local${path}`, init);

const applyMigrations = async () => {
  for (const sql of Object.entries(migrations).sort(([left], [right]) => left.localeCompare(right)).map(([, value]) => value)) {
    const statements = sql.split(";").map((value) => value.trim()).filter(Boolean);
    for (let index = 0; index < statements.length; index += 50)
      await database.batch(statements.slice(index, index + 50).map((statement) => database.prepare(statement)));
  }
};

const seed = async () => {
  await database.batch([
    database.prepare("DELETE FROM sales_daily WHERE tenant_id=?").bind(tenantId),
    database.prepare("DELETE FROM sales_daily_weekday WHERE tenant_id=?").bind(tenantId),
    database.prepare("DELETE FROM sales_product_year WHERE tenant_id=?").bind(tenantId),
    database.prepare("DELETE FROM sales_product_year_summary WHERE tenant_id=?").bind(tenantId),
    database.prepare("DELETE FROM stock_snapshots WHERE tenant_id=?").bind(tenantId),
    database.prepare("DELETE FROM alerts WHERE tenant_id=?").bind(tenantId),
    database.prepare("DELETE FROM products WHERE tenant_id=?").bind(tenantId),
    database.prepare("DELETE FROM stores WHERE tenant_id=?").bind(tenantId),
    database.prepare("DELETE FROM tenants WHERE id=?").bind(tenantId),
  ]);
  await database.prepare("INSERT INTO tenants(id,name,created_at) VALUES(?,?,?)").bind(tenantId, tenantId, asOf).run();
  await database.prepare("INSERT INTO stores(id,name,code,tenant_id) VALUES(?,?,?,?)").bind(storeId, storeId, storeId, tenantId).run();
  await database.prepare("INSERT INTO store_departments(store_id,department,tenant_id) VALUES(?,?,?)").bind(storeId, "book", tenantId).run();
  await database.prepare("INSERT INTO products(id,name,code,jan,department,condition,price,lead_time_days,safety_stock,target_stock,tenant_id) VALUES(?,?,?,?,?,?,?,?,?,?,?)").bind(productId, productId, "C-IMPORT-API-OVERWRITE", "4900000000001", "book", "new", 100, 7, 2, 10, tenantId).run();
  await seedFictionalTrendFixture(database, "漫画");
  await database.prepare("INSERT INTO stock_snapshots(store_id,product_id,on_hand,in_transit,on_order,as_of,tenant_id) VALUES(?,?,?,?,?,?,?)").bind(storeId, productId, 5, 0, 0, asOf, tenantId).run();
  await database.prepare("INSERT INTO alerts(id,kind,product_id,store_id,status,created_at,tenant_id) VALUES(?,?,?,?,?,?,?)").bind("A-IMPORT-API-OVERWRITE", "reorder-point-breach", productId, storeId, "未対応", `${asOf}T00:00:00.000Z`, tenantId).run();
};

const importSales = async (transactionId: string, quantity: number) => {
  const csv = `取引明細ID,取引日時,店舗コード,商品コード,商品名,部門名,数量,販売単価,値引き後計\n${transactionId},2026/12/20 09:00:00,${storeId},4900000000001,${productId},book,${quantity},100,${quantity * 100}`;
  const response = await handleApi(request("/api/imports", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind: "sales", csv }) }), createDeps(workerEnv, tenantId), undefined, undefined, undefined, true);
  expect(response.status).toBe(200);
};

const responseValues = async () => {
  const deps = createDeps(workerEnv, tenantId);
  const alerts = await (await handleApi(request(`/api/alerts?asOf=${asOf}`), deps, undefined, undefined, undefined, true)).json();
  const products = await (await handleApi(request(`/api/products?asOf=${asOf}`), deps, undefined, undefined, undefined, true)).json();
  return JSON.parse(JSON.stringify({ alerts, products }, (key, value: unknown) => key === "id" ? "NORMALIZED_ID" : key === "createdAt" ? "NORMALIZED_TIMESTAMP" : value)) as unknown;
};

describe("sales import API forecast reads", () => {
  beforeAll(async () => {
    vi.setSystemTime(new Date(`${asOf}T12:00:00.000Z`));
    await applyMigrations();
    await seed();
  });

  it("pins alerts and products after an import and same-day overwrite", async () => {
    await importSales("TX-IMPORT-API-FIRST", 2);
    const firstWrite = await responseValues();
    await importSales("TX-IMPORT-API-OVERWRITE", 9);
    const overwrittenDay = await responseValues();
    await expect({ firstWrite, overwrittenDay }).toMatchInlineSnapshot(`
      {
        "firstWrite": {
          "alerts": [
            {
              "createdAt": "NORMALIZED_TIMESTAMP",
              "effectiveStock": -2,
              "id": "NORMALIZED_ID",
              "kind": "shortage-risk",
              "previous4WeeksSales": 0,
              "price": 100,
              "productId": "P-IMPORT-API-OVERWRITE",
              "profitAmount": null,
              "purchaseAmount": null,
              "quantity": 4,
              "recent4WeeksSales": 2,
              "reorderBreakdown": {
                "dailyDemand": 0.08056587489211604,
                "effectiveStock": -2,
                "inTransit": 0,
                "leadTimeDays": 7,
                "leadTimeSource": "default",
                "onHand": -2,
                "onOrder": 0,
                "orderQuantity": 4,
                "reorderPoint": 1.1279222484896245,
                "reviewPeriodDays": 7,
                "safetyStock": 0,
                "serviceLevel": 0.95,
                "targetStock": 1.691883372734437,
              },
              "returnDeadline": null,
              "returnReason": "返品期限 －",
              "returnable": false,
              "status": "未対応",
              "stockCounts": [],
              "stockDays": -24.824406148113642,
              "stockValueAmount": null,
              "storeId": "S-IMPORT-API-OVERWRITE",
              "targetStock": 1.691883372734437,
              "unitCost": null,
            },
            {
              "createdAt": "NORMALIZED_TIMESTAMP",
              "effectiveStock": -2,
              "id": "NORMALIZED_ID",
              "kind": "reorder-point-breach",
              "previous4WeeksSales": 0,
              "price": 100,
              "productId": "P-IMPORT-API-OVERWRITE",
              "profitAmount": null,
              "purchaseAmount": null,
              "quantity": 4,
              "recent4WeeksSales": 2,
              "reorderBreakdown": {
                "dailyDemand": 0.08056587489211604,
                "effectiveStock": -2,
                "inTransit": 0,
                "leadTimeDays": 7,
                "leadTimeSource": "default",
                "onHand": -2,
                "onOrder": 0,
                "orderQuantity": 4,
                "reorderPoint": 1.1279222484896245,
                "reviewPeriodDays": 7,
                "safetyStock": 0,
                "serviceLevel": 0.95,
                "targetStock": 1.691883372734437,
              },
              "returnDeadline": null,
              "returnReason": "返品期限 －",
              "returnable": false,
              "status": "未対応",
              "stockCounts": [],
              "stockDays": -24.824406148113642,
              "stockValueAmount": null,
              "storeId": "S-IMPORT-API-OVERWRITE",
              "targetStock": 1.691883372734437,
              "unitCost": null,
            },
          ],
          "products": [
            {
              "actualSalesAfterAsOf": 0,
              "asOf": "2026-12-21",
              "averageDailySales": 0.005479452054794521,
              "code": "C-IMPORT-API-OVERWRITE",
              "condition": "new",
              "department": "book",
              "forecastDifference": null,
              "forecastSalesQuantity": 7.250928740290444,
              "id": "NORMALIZED_ID",
              "jan": "4900000000001",
              "leadTimeDays": 7,
              "marketDate": null,
              "marketPrice": null,
              "marketSource": null,
              "monthlySales": [
                0,
                0,
                0,
                0,
                0,
                0,
                0,
                0,
                0,
                0,
                0,
                2,
              ],
              "name": "P-IMPORT-API-OVERWRITE",
              "netTrendTerm": null,
              "previous4WeeksSales": 0,
              "price": 100,
              "recent4WeeksSales": 2,
              "recentWeeklySales": [
                0,
                0,
                0,
                0,
                0,
                0,
                0,
                0,
                0,
                0,
                0,
                2,
              ],
              "returnDeadline": null,
              "safetyStock": 0,
              "salesMonths": [
                "2026-01",
                "2026-02",
                "2026-03",
                "2026-04",
                "2026-05",
                "2026-06",
                "2026-07",
                "2026-08",
                "2026-09",
                "2026-10",
                "2026-11",
                "2026-12",
              ],
              "sellThroughRate": null,
              "stock": -2,
              "stockByStore": [
                {
                  "onHand": -2,
                  "storeId": "S-IMPORT-API-OVERWRITE",
                  "targetStock": 10,
                },
              ],
              "targetStock": 1.691883372734437,
              "tradeTerm": null,
              "unitCost": null,
              "weeklySales": [
                0,
                0,
                0,
                0,
                0,
                0,
                0,
                0,
                0,
                0,
                0,
                2,
              ],
              "weeklySalesStartDates": [
                "2026-09-28",
                "2026-10-05",
                "2026-10-12",
                "2026-10-19",
                "2026-10-26",
                "2026-11-02",
                "2026-11-09",
                "2026-11-16",
                "2026-11-23",
                "2026-11-30",
                "2026-12-07",
                "2026-12-14",
              ],
            },
          ],
        },
        "overwrittenDay": {
          "alerts": [
            {
              "createdAt": "NORMALIZED_TIMESTAMP",
              "effectiveStock": -11,
              "id": "NORMALIZED_ID",
              "kind": "shortage-risk",
              "previous4WeeksSales": 0,
              "price": 100,
              "productId": "P-IMPORT-API-OVERWRITE",
              "profitAmount": null,
              "purchaseAmount": null,
              "quantity": 21,
              "recent4WeeksSales": 11,
              "reorderBreakdown": {
                "dailyDemand": 0.4431123119066383,
                "effectiveStock": -11,
                "inTransit": 0,
                "leadTimeDays": 7,
                "leadTimeSource": "default",
                "onHand": -11,
                "onOrder": 0,
                "orderQuantity": 21,
                "reorderPoint": 6.203572366692936,
                "reviewPeriodDays": 7,
                "safetyStock": 0,
                "serviceLevel": 0.95,
                "targetStock": 9.305358550039404,
              },
              "returnDeadline": null,
              "returnReason": "返品期限 －",
              "returnable": false,
              "status": "未対応",
              "stockCounts": [],
              "stockDays": -24.82440614811364,
              "stockValueAmount": null,
              "storeId": "S-IMPORT-API-OVERWRITE",
              "targetStock": 9.305358550039404,
              "unitCost": null,
            },
            {
              "createdAt": "NORMALIZED_TIMESTAMP",
              "effectiveStock": -11,
              "id": "NORMALIZED_ID",
              "kind": "reorder-point-breach",
              "previous4WeeksSales": 0,
              "price": 100,
              "productId": "P-IMPORT-API-OVERWRITE",
              "profitAmount": null,
              "purchaseAmount": null,
              "quantity": 21,
              "recent4WeeksSales": 11,
              "reorderBreakdown": {
                "dailyDemand": 0.4431123119066383,
                "effectiveStock": -11,
                "inTransit": 0,
                "leadTimeDays": 7,
                "leadTimeSource": "default",
                "onHand": -11,
                "onOrder": 0,
                "orderQuantity": 21,
                "reorderPoint": 6.203572366692936,
                "reviewPeriodDays": 7,
                "safetyStock": 0,
                "serviceLevel": 0.95,
                "targetStock": 9.305358550039404,
              },
              "returnDeadline": null,
              "returnReason": "返品期限 －",
              "returnable": false,
              "status": "未対応",
              "stockCounts": [],
              "stockDays": -24.82440614811364,
              "stockValueAmount": null,
              "storeId": "S-IMPORT-API-OVERWRITE",
              "targetStock": 9.305358550039404,
              "unitCost": null,
            },
          ],
          "products": [
            {
              "actualSalesAfterAsOf": 0,
              "asOf": "2026-12-21",
              "averageDailySales": 0.030136986301369864,
              "code": "C-IMPORT-API-OVERWRITE",
              "condition": "new",
              "department": "book",
              "forecastDifference": null,
              "forecastSalesQuantity": 39.88010807159745,
              "id": "NORMALIZED_ID",
              "jan": "4900000000001",
              "leadTimeDays": 7,
              "marketDate": null,
              "marketPrice": null,
              "marketSource": null,
              "monthlySales": [
                0,
                0,
                0,
                0,
                0,
                0,
                0,
                0,
                0,
                0,
                0,
                11,
              ],
              "name": "P-IMPORT-API-OVERWRITE",
              "netTrendTerm": null,
              "previous4WeeksSales": 0,
              "price": 100,
              "recent4WeeksSales": 11,
              "recentWeeklySales": [
                0,
                0,
                0,
                0,
                0,
                0,
                0,
                0,
                0,
                0,
                0,
                11,
              ],
              "returnDeadline": null,
              "safetyStock": 0,
              "salesMonths": [
                "2026-01",
                "2026-02",
                "2026-03",
                "2026-04",
                "2026-05",
                "2026-06",
                "2026-07",
                "2026-08",
                "2026-09",
                "2026-10",
                "2026-11",
                "2026-12",
              ],
              "sellThroughRate": null,
              "stock": -11,
              "stockByStore": [
                {
                  "onHand": -11,
                  "storeId": "S-IMPORT-API-OVERWRITE",
                  "targetStock": 10,
                },
              ],
              "targetStock": 9.305358550039404,
              "tradeTerm": null,
              "unitCost": null,
              "weeklySales": [
                0,
                0,
                0,
                0,
                0,
                0,
                0,
                0,
                0,
                0,
                0,
                11,
              ],
              "weeklySalesStartDates": [
                "2026-09-28",
                "2026-10-05",
                "2026-10-12",
                "2026-10-19",
                "2026-10-26",
                "2026-11-02",
                "2026-11-09",
                "2026-11-16",
                "2026-11-23",
                "2026-11-30",
                "2026-12-07",
                "2026-12-14",
              ],
            },
          ],
        },
      }
    `);
  });
});
