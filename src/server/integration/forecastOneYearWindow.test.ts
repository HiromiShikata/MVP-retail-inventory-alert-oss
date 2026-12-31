import { env } from "cloudflare:test";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { D1GoogleTrendsRepository } from "../adapter/d1/googleTrends";
import { D1Deps } from "../adapter/d1";
import { handleApi } from "../adapter/http/router";
import { createDeps } from "../composition";
import { importSalesAndPurchases } from "../usecases/salesImport";

type MigrationMap = Record<string, string>;
declare global { interface ImportMeta { glob: (pattern: string, options: { query: string; import: "default"; eager: true }) => MigrationMap } }

const migrations = import.meta.glob("../../../migrations/*.sql", { query: "?raw", import: "default", eager: true });
const database = env.DB;
const tenantId = "T-SAMPLE";
const generatedTenantId = "T-WINDOW-PIN";
const request = (path: string) => new Request(`https://test.local${path}`);

beforeAll(() => { vi.setSystemTime(new Date("2026-12-21T12:00:00.000Z")); });
afterAll(() => { vi.useRealTimers(); });

const applyMigration = async (sql: string) => {
  const statements = sql.split(";").map((value) => value.trim()).filter(Boolean);
  for (let index = 0; index < statements.length; index += 50) {
    await database.batch(statements.slice(index, index + 50).map((statement) => database.prepare(statement)));
  }
};

const applyAllMigrations = async () => {
  for (const [, sql] of Object.entries(migrations).sort(([left], [right]) => left.localeCompare(right))) await applyMigration(sql);
};

describe("Google Trends term series", () => {
  beforeAll(applyAllMigrations);

  it("contains one JSON series equal to every seeded weekly term", async () => {
    const weekly = (await database.prepare("SELECT search_term searchTerm, week_start weekStart, value, fetched_at fetchedAt FROM google_trends_weekly ORDER BY search_term, week_start").all<{ searchTerm: string; weekStart: string; value: number; fetchedAt: string }>()).results;
    const series = (await database.prepare("SELECT search_term searchTerm, weeks_json weeksJson FROM google_trends_term_series ORDER BY search_term").all<{ searchTerm: string; weeksJson: string }>()).results;
    const expected = new Map<string, unknown[]>(weekly.map((row: { searchTerm: string }) => [row.searchTerm, []]));
    for (const row of weekly) expected.get(row.searchTerm)!.push([row.weekStart, row.value, row.fetchedAt]);
    expect(series).toEqual([...expected].map(([searchTerm, weeks]) => ({ searchTerm, weeksJson: JSON.stringify(weeks) })));
  });

  it("writes the weekly and term series tables together", async () => {
    await database.batch([
      database.prepare("INSERT INTO google_trends_weekly(search_term, week_start, value, fetched_at) VALUES (?, ?, ?, ?) ON CONFLICT(search_term, week_start) DO UPDATE SET value = excluded.value, fetched_at = excluded.fetched_at").bind("series-test", "2026-12-21", 37, "2026-12-28T00:00:00.000Z"),
      database.prepare("INSERT INTO google_trends_term_series(search_term, weeks_json) VALUES (?, (SELECT json_group_array(json_array(week_start, value, fetched_at) ORDER BY week_start) FROM google_trends_weekly WHERE search_term=?)) ON CONFLICT(search_term) DO UPDATE SET weeks_json = excluded.weeks_json").bind("series-test", "series-test"),
    ]);
    const weekly = await database.prepare("SELECT week_start weekStart, value, fetched_at fetchedAt FROM google_trends_weekly WHERE search_term='series-test'").all();
    const series = await database.prepare("SELECT weeks_json weeksJson FROM google_trends_term_series WHERE search_term='series-test'").first<{ weeksJson: string }>();
    expect(weekly.results).toEqual([{ weekStart: "2026-12-21", value: 37, fetchedAt: "2026-12-28T00:00:00.000Z" }]);
    expect(series).toEqual({ weeksJson: JSON.stringify([["2026-12-21", 37, "2026-12-28T00:00:00.000Z"]]) });
  });

  it("serves term and all reads from the term series table", async () => {
    await database.prepare("CREATE TABLE IF NOT EXISTS google_trends_term_series(search_term TEXT PRIMARY KEY, weeks_json TEXT NOT NULL)").run();
    await database.prepare("DELETE FROM google_trends_weekly WHERE search_term='read-source-test'").run();
    await database.prepare("DELETE FROM google_trends_term_series WHERE search_term='read-source-test'").run();
    await database.prepare("INSERT INTO google_trends_weekly(search_term, week_start, value, fetched_at) VALUES('read-source-test', '2026-12-21', 11, '2026-12-28T00:00:00.000Z')").run();
    await database.prepare("INSERT INTO google_trends_term_series(search_term, weeks_json) VALUES('read-source-test', ?)").bind(JSON.stringify([["2026-12-21", 99, "2026-12-29T00:00:00.000Z"]])).run();
    const repository = new D1GoogleTrendsRepository(database);
    expect(await repository.listByTerm("read-source-test")).toEqual([{ searchTerm: "read-source-test", weekStart: "2026-12-21", value: 99, fetchedAt: "2026-12-29T00:00:00.000Z" }]);
    expect((await repository.listAll()).find((row) => row.searchTerm === "read-source-test")).toEqual({ searchTerm: "read-source-test", weekStart: "2026-12-21", value: 99, fetchedAt: "2026-12-29T00:00:00.000Z" });
  });
});

describe("generated D1 one-year forecast pins", () => {
  beforeAll(async () => {
    const storesTable = await database.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='stores'").first<{ name: string }>();
    if (!storesTable) await applyAllMigrations();
    const stores = ["S-WINDOW-A", "S-WINDOW-B"];
    const products = [
      ["P-WINDOW-1", "J-WINDOW-1", "漫画"],
      ["P-WINDOW-2", "J-WINDOW-2", "漫画"],
      ["P-WINDOW-3", "J-WINDOW-3", "漫画"],
    ] as const;
    await database.batch([
      ...stores.map((storeId) => database.prepare("INSERT OR IGNORE INTO stores(id,name,code,tenant_id,org_unit_id) VALUES(?,?,?,?,?)").bind(storeId, storeId, storeId, generatedTenantId, `OU-${storeId}`)),
      ...stores.map((storeId) => database.prepare("INSERT OR IGNORE INTO store_departments(store_id,department,tenant_id,org_unit_id) VALUES(?,?,?,?)").bind(storeId, "book", generatedTenantId, `OU-${storeId}-book`)),
      ...products.map(([productId, jan, department], index) => database.prepare("INSERT OR IGNORE INTO products(id,name,code,jan,department,condition,price,lead_time_days,safety_stock,target_stock,net_trend_term,tenant_id) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)").bind(productId, productId, `C-${productId}`, jan, department, "new", 100 + index * 20, 3 + index, 2 + index, 20 + index, "漫画", generatedTenantId)),
      ...[
        ["A-WINDOW-MIDWEEK", "2026-06-17T12:00:00Z"],
        ["A-WINDOW-MONTH-END", "2026-11-30T12:00:00Z"],
        ["A-WINDOW-YEAR", "2025-12-31T12:00:00Z"],
      ].map(([alertId, createdAt]) => database.prepare("INSERT OR IGNORE INTO alerts(id,kind,product_id,store_id,status,created_at,tenant_id) VALUES(?,?,?,?,?,?,?)").bind(alertId, "reorder-point-breach", "P-WINDOW-1", "S-WINDOW-A", "未対応", createdAt, generatedTenantId)),
    ]);
    const deps = new D1Deps(database, generatedTenantId);
    for (const storeId of stores) for (const [productId] of products) await deps.stock.upsert({ storeId, productId, onHand: 10000, inTransit: 1, onOrder: 2, asOf: "2026-12-21" });
    const start = Date.parse("2025-10-01T00:00:00Z");
    for (let dayOffset = 0; dayOffset <= 430; dayOffset += 1) {
      if (dayOffset % 7 !== 0) continue;
      const soldOn = new Date(start + dayOffset * 86400000).toISOString().slice(0, 10);
      for (let storeIndex = 0; storeIndex < stores.length; storeIndex += 1) {
        for (let productIndex = 0; productIndex < products.length; productIndex += 1) {
          if ((dayOffset + storeIndex + productIndex) % 17 === 0) continue;
          const quantity = 1 + ((dayOffset * 3 + storeIndex + productIndex) % 5);
          const price = 100 + productIndex * 20;
          const amount = dayOffset % 29 === 0 ? Math.floor(quantity * price * 0.7) : quantity * price;
          await deps.sales.upsert({ storeId: stores[storeIndex], productId: products[productIndex][0], soldOn, quantity, amount: dayOffset % 23 === 0 ? null : amount });
        }
      }
    }
    const correctedDate = "2026-12-15";
    await deps.sales.upsert({ storeId: stores[0], productId: products[0][0], soldOn: correctedDate, quantity: 2, amount: 200 });
    await deps.sales.upsert({ storeId: stores[0], productId: products[0][0], soldOn: correctedDate, quantity: 9, amount: 900 });
    const bulkSalesCsv = [
      "取引明細ID,取引日時,店舗コード,商品コード,商品名,部門名,数量,販売単価,値引き後計",
      "TX-WINDOW-001,2026/12/19 09:30:00,S-WINDOW-A,J-WINDOW-1,P-WINDOW-1,本,2,100,180",
    ].join("\n");
    const importResult = await importSalesAndPurchases(deps, new TextEncoder().encode(bulkSalesCsv), "2026-12-28T00:00:00.000Z", undefined, true);
    expect(importResult.format).toBe("smaregi-sales");
  });

  it("pins the full alerts JSON at a mid-week one-year boundary", async () => {
    const response = await handleApi(request("/api/alerts?asOf=2026-12-21"), createDeps({ DB: database, ASSETS: { fetch: async () => new Response() } }, generatedTenantId), undefined, true, false, true);
    expect((await response.json() as Record<string, unknown>[]).map((alert) => ({ ...alert, id: "PINNED-ALERT-ID" }))).toMatchInlineSnapshot(`
      [
        {
          "createdAt": "2026-12-21T00:00:00.000Z",
          "effectiveStock": 10001,
          "id": "PINNED-ALERT-ID",
          "kind": "stagnation",
          "previous4WeeksSales": 14,
          "price": 100,
          "productId": "P-WINDOW-1",
          "profitAmount": null,
          "purchaseAmount": null,
          "quantity": 9998,
          "recent4WeeksSales": 14,
          "returnDeadline": null,
          "returnReason": "返品期限 －",
          "returnable": false,
          "status": "未対応",
          "stockCounts": [],
          "stockDays": 28589.324812411676,
          "stockValueAmount": null,
          "storeId": "S-WINDOW-A",
          "targetStock": 13.825745213555809,
          "unitCost": null,
        },
        {
          "createdAt": "2026-12-21T00:00:00.000Z",
          "effectiveStock": 10003,
          "id": "PINNED-ALERT-ID",
          "kind": "stagnation",
          "previous4WeeksSales": 13,
          "price": 100,
          "productId": "P-WINDOW-1",
          "profitAmount": null,
          "purchaseAmount": null,
          "quantity": 10000,
          "recent4WeeksSales": 5,
          "returnDeadline": null,
          "returnReason": "返品期限 －",
          "returnable": false,
          "status": "未対応",
          "stockCounts": [],
          "stockDays": 30491.232300064126,
          "stockValueAmount": null,
          "storeId": "S-WINDOW-B",
          "targetStock": 11.10473156323623,
          "unitCost": null,
        },
      ]
    `);
  });

  it("pins every product forecast at two as-of dates", async () => {
    const deps = createDeps({ DB: database, ASSETS: { fetch: async () => new Response() } }, generatedTenantId);
    const results = [];
    for (const asOf of ["2026-06-17", "2026-12-21"]) {
      for (const productId of ["P-WINDOW-1", "P-WINDOW-2", "P-WINDOW-3"]) {
        results.push({ asOf, productId, forecast: await (await handleApi(request(`/api/products/${productId}/demand-forecast?asOf=${asOf}`), deps, undefined, true, false, true)).json() });
      }
    }
    expect(results).toMatchInlineSnapshot(`
      [
        {
          "asOf": "2026-06-17",
          "forecast": {
            "forecast": {
              "annualDaily": 0.8361526673013466,
              "correctedDaily": 0.7953935062974585,
              "correction": {
                "factor": 0.9401986183074266,
                "state": "ok",
              },
              "regularDaily": 0.8459845513593176,
              "saleWeeksUnpriced": true,
            },
            "trend": {
              "fetchedAt": "2026-12-26T05:30:35.669Z",
              "state": "ok",
              "term": "漫画",
              "weeks": [
                {
                  "value": 91,
                  "weekStart": "2025-12-21",
                },
                {
                  "value": 100,
                  "weekStart": "2025-12-28",
                },
                {
                  "value": 96,
                  "weekStart": "2026-01-04",
                },
                {
                  "value": 93,
                  "weekStart": "2026-01-11",
                },
                {
                  "value": 90,
                  "weekStart": "2026-01-18",
                },
                {
                  "value": 93,
                  "weekStart": "2026-01-25",
                },
                {
                  "value": 96,
                  "weekStart": "2026-02-01",
                },
                {
                  "value": 90,
                  "weekStart": "2026-02-08",
                },
                {
                  "value": 91,
                  "weekStart": "2026-02-15",
                },
                {
                  "value": 92,
                  "weekStart": "2026-02-22",
                },
                {
                  "value": 90,
                  "weekStart": "2026-03-01",
                },
                {
                  "value": 84,
                  "weekStart": "2026-03-08",
                },
                {
                  "value": 86,
                  "weekStart": "2026-03-15",
                },
                {
                  "value": 92,
                  "weekStart": "2026-03-22",
                },
                {
                  "value": 89,
                  "weekStart": "2026-03-29",
                },
                {
                  "value": 87,
                  "weekStart": "2026-04-05",
                },
                {
                  "value": 87,
                  "weekStart": "2026-04-12",
                },
                {
                  "value": 82,
                  "weekStart": "2026-04-19",
                },
                {
                  "value": 86,
                  "weekStart": "2026-04-26",
                },
                {
                  "value": 95,
                  "weekStart": "2026-05-03",
                },
                {
                  "value": 86,
                  "weekStart": "2026-05-10",
                },
                {
                  "value": 85,
                  "weekStart": "2026-05-17",
                },
                {
                  "value": 85,
                  "weekStart": "2026-05-24",
                },
                {
                  "value": 84,
                  "weekStart": "2026-05-31",
                },
                {
                  "value": 84,
                  "weekStart": "2026-06-07",
                },
                {
                  "value": 82,
                  "weekStart": "2026-06-14",
                },
              ],
            },
          },
          "productId": "P-WINDOW-1",
        },
        {
          "asOf": "2026-06-17",
          "forecast": {
            "forecast": {
              "annualDaily": 0.918460631357369,
              "correctedDaily": 0.8884765694842827,
              "correction": {
                "factor": 0.9401986183074266,
                "state": "ok",
              },
              "regularDaily": 0.9449881675892531,
              "saleWeeksUnpriced": true,
            },
            "trend": {
              "fetchedAt": "2026-12-26T05:30:35.669Z",
              "state": "ok",
              "term": "漫画",
              "weeks": [
                {
                  "value": 91,
                  "weekStart": "2025-12-21",
                },
                {
                  "value": 100,
                  "weekStart": "2025-12-28",
                },
                {
                  "value": 96,
                  "weekStart": "2026-01-04",
                },
                {
                  "value": 93,
                  "weekStart": "2026-01-11",
                },
                {
                  "value": 90,
                  "weekStart": "2026-01-18",
                },
                {
                  "value": 93,
                  "weekStart": "2026-01-25",
                },
                {
                  "value": 96,
                  "weekStart": "2026-02-01",
                },
                {
                  "value": 90,
                  "weekStart": "2026-02-08",
                },
                {
                  "value": 91,
                  "weekStart": "2026-02-15",
                },
                {
                  "value": 92,
                  "weekStart": "2026-02-22",
                },
                {
                  "value": 90,
                  "weekStart": "2026-03-01",
                },
                {
                  "value": 84,
                  "weekStart": "2026-03-08",
                },
                {
                  "value": 86,
                  "weekStart": "2026-03-15",
                },
                {
                  "value": 92,
                  "weekStart": "2026-03-22",
                },
                {
                  "value": 89,
                  "weekStart": "2026-03-29",
                },
                {
                  "value": 87,
                  "weekStart": "2026-04-05",
                },
                {
                  "value": 87,
                  "weekStart": "2026-04-12",
                },
                {
                  "value": 82,
                  "weekStart": "2026-04-19",
                },
                {
                  "value": 86,
                  "weekStart": "2026-04-26",
                },
                {
                  "value": 95,
                  "weekStart": "2026-05-03",
                },
                {
                  "value": 86,
                  "weekStart": "2026-05-10",
                },
                {
                  "value": 85,
                  "weekStart": "2026-05-17",
                },
                {
                  "value": 85,
                  "weekStart": "2026-05-24",
                },
                {
                  "value": 84,
                  "weekStart": "2026-05-31",
                },
                {
                  "value": 84,
                  "weekStart": "2026-06-07",
                },
                {
                  "value": 82,
                  "weekStart": "2026-06-14",
                },
              ],
            },
          },
          "productId": "P-WINDOW-2",
        },
        {
          "asOf": "2026-06-17",
          "forecast": {
            "forecast": {
              "annualDaily": 0.8636384344086026,
              "correctedDaily": 0.8224564821519266,
              "correction": {
                "factor": 0.9401986183074266,
                "state": "ok",
              },
              "regularDaily": 0.874768869191211,
              "saleWeeksUnpriced": true,
            },
            "trend": {
              "fetchedAt": "2026-12-26T05:30:35.669Z",
              "state": "ok",
              "term": "漫画",
              "weeks": [
                {
                  "value": 91,
                  "weekStart": "2025-12-21",
                },
                {
                  "value": 100,
                  "weekStart": "2025-12-28",
                },
                {
                  "value": 96,
                  "weekStart": "2026-01-04",
                },
                {
                  "value": 93,
                  "weekStart": "2026-01-11",
                },
                {
                  "value": 90,
                  "weekStart": "2026-01-18",
                },
                {
                  "value": 93,
                  "weekStart": "2026-01-25",
                },
                {
                  "value": 96,
                  "weekStart": "2026-02-01",
                },
                {
                  "value": 90,
                  "weekStart": "2026-02-08",
                },
                {
                  "value": 91,
                  "weekStart": "2026-02-15",
                },
                {
                  "value": 92,
                  "weekStart": "2026-02-22",
                },
                {
                  "value": 90,
                  "weekStart": "2026-03-01",
                },
                {
                  "value": 84,
                  "weekStart": "2026-03-08",
                },
                {
                  "value": 86,
                  "weekStart": "2026-03-15",
                },
                {
                  "value": 92,
                  "weekStart": "2026-03-22",
                },
                {
                  "value": 89,
                  "weekStart": "2026-03-29",
                },
                {
                  "value": 87,
                  "weekStart": "2026-04-05",
                },
                {
                  "value": 87,
                  "weekStart": "2026-04-12",
                },
                {
                  "value": 82,
                  "weekStart": "2026-04-19",
                },
                {
                  "value": 86,
                  "weekStart": "2026-04-26",
                },
                {
                  "value": 95,
                  "weekStart": "2026-05-03",
                },
                {
                  "value": 86,
                  "weekStart": "2026-05-10",
                },
                {
                  "value": 85,
                  "weekStart": "2026-05-17",
                },
                {
                  "value": 85,
                  "weekStart": "2026-05-24",
                },
                {
                  "value": 84,
                  "weekStart": "2026-05-31",
                },
                {
                  "value": 84,
                  "weekStart": "2026-06-07",
                },
                {
                  "value": 82,
                  "weekStart": "2026-06-14",
                },
              ],
            },
          },
          "productId": "P-WINDOW-3",
        },
        {
          "asOf": "2026-12-21",
          "forecast": {
            "forecast": {
              "annualDaily": 0.8231156122933877,
              "correctedDaily": 0.6960219315705644,
              "correction": {
                "factor": 0.9630700778642936,
                "state": "ok",
              },
              "regularDaily": 0.722711615248253,
              "saleWeeksUnpriced": true,
            },
            "trend": {
              "fetchedAt": "2026-12-26T05:30:35.669Z",
              "state": "ok",
              "term": "漫画",
              "weeks": [
                {
                  "value": 100,
                  "weekStart": "2025-12-28",
                },
                {
                  "value": 96,
                  "weekStart": "2026-01-04",
                },
                {
                  "value": 93,
                  "weekStart": "2026-01-11",
                },
                {
                  "value": 90,
                  "weekStart": "2026-01-18",
                },
                {
                  "value": 93,
                  "weekStart": "2026-01-25",
                },
                {
                  "value": 96,
                  "weekStart": "2026-02-01",
                },
                {
                  "value": 90,
                  "weekStart": "2026-02-08",
                },
                {
                  "value": 91,
                  "weekStart": "2026-02-15",
                },
                {
                  "value": 92,
                  "weekStart": "2026-02-22",
                },
                {
                  "value": 90,
                  "weekStart": "2026-03-01",
                },
                {
                  "value": 84,
                  "weekStart": "2026-03-08",
                },
                {
                  "value": 86,
                  "weekStart": "2026-03-15",
                },
                {
                  "value": 92,
                  "weekStart": "2026-03-22",
                },
                {
                  "value": 89,
                  "weekStart": "2026-03-29",
                },
                {
                  "value": 87,
                  "weekStart": "2026-04-05",
                },
                {
                  "value": 87,
                  "weekStart": "2026-04-12",
                },
                {
                  "value": 82,
                  "weekStart": "2026-04-19",
                },
                {
                  "value": 86,
                  "weekStart": "2026-04-26",
                },
                {
                  "value": 95,
                  "weekStart": "2026-05-03",
                },
                {
                  "value": 86,
                  "weekStart": "2026-05-10",
                },
                {
                  "value": 85,
                  "weekStart": "2026-05-17",
                },
                {
                  "value": 85,
                  "weekStart": "2026-05-24",
                },
                {
                  "value": 84,
                  "weekStart": "2026-05-31",
                },
                {
                  "value": 84,
                  "weekStart": "2026-06-07",
                },
                {
                  "value": 82,
                  "weekStart": "2026-06-14",
                },
                {
                  "value": 84,
                  "weekStart": "2026-06-21",
                },
                {
                  "value": 83,
                  "weekStart": "2026-06-28",
                },
                {
                  "value": 81,
                  "weekStart": "2026-07-05",
                },
                {
                  "value": 83,
                  "weekStart": "2026-07-12",
                },
                {
                  "value": 84,
                  "weekStart": "2026-07-19",
                },
                {
                  "value": 85,
                  "weekStart": "2026-07-26",
                },
                {
                  "value": 86,
                  "weekStart": "2026-08-02",
                },
                {
                  "value": 92,
                  "weekStart": "2026-08-09",
                },
                {
                  "value": 91,
                  "weekStart": "2026-08-16",
                },
                {
                  "value": 84,
                  "weekStart": "2026-08-23",
                },
                {
                  "value": 80,
                  "weekStart": "2026-08-30",
                },
                {
                  "value": 83,
                  "weekStart": "2026-09-06",
                },
                {
                  "value": 82,
                  "weekStart": "2026-09-13",
                },
                {
                  "value": 92,
                  "weekStart": "2026-09-20",
                },
                {
                  "value": 84,
                  "weekStart": "2026-09-27",
                },
                {
                  "value": 80,
                  "weekStart": "2026-10-04",
                },
                {
                  "value": 87,
                  "weekStart": "2026-10-11",
                },
                {
                  "value": 82,
                  "weekStart": "2026-10-18",
                },
                {
                  "value": 80,
                  "weekStart": "2026-10-25",
                },
                {
                  "value": 92,
                  "weekStart": "2026-11-01",
                },
                {
                  "value": 79,
                  "weekStart": "2026-11-08",
                },
                {
                  "value": 82,
                  "weekStart": "2026-11-15",
                },
                {
                  "value": 81,
                  "weekStart": "2026-11-22",
                },
                {
                  "value": 83,
                  "weekStart": "2026-11-29",
                },
                {
                  "value": 85,
                  "weekStart": "2026-12-06",
                },
                {
                  "value": 83,
                  "weekStart": "2026-12-13",
                },
                {
                  "value": 82,
                  "weekStart": "2026-12-20",
                },
              ],
            },
          },
          "productId": "P-WINDOW-1",
        },
        {
          "asOf": "2026-12-21",
          "forecast": {
            "forecast": {
              "annualDaily": 0.7201988845744174,
              "correctedDaily": 0.7011925007428332,
              "correction": {
                "factor": 0.9630700778642936,
                "state": "ok",
              },
              "regularDaily": 0.7280804552642726,
              "saleWeeksUnpriced": true,
            },
            "trend": {
              "fetchedAt": "2026-12-26T05:30:35.669Z",
              "state": "ok",
              "term": "漫画",
              "weeks": [
                {
                  "value": 100,
                  "weekStart": "2025-12-28",
                },
                {
                  "value": 96,
                  "weekStart": "2026-01-04",
                },
                {
                  "value": 93,
                  "weekStart": "2026-01-11",
                },
                {
                  "value": 90,
                  "weekStart": "2026-01-18",
                },
                {
                  "value": 93,
                  "weekStart": "2026-01-25",
                },
                {
                  "value": 96,
                  "weekStart": "2026-02-01",
                },
                {
                  "value": 90,
                  "weekStart": "2026-02-08",
                },
                {
                  "value": 91,
                  "weekStart": "2026-02-15",
                },
                {
                  "value": 92,
                  "weekStart": "2026-02-22",
                },
                {
                  "value": 90,
                  "weekStart": "2026-03-01",
                },
                {
                  "value": 84,
                  "weekStart": "2026-03-08",
                },
                {
                  "value": 86,
                  "weekStart": "2026-03-15",
                },
                {
                  "value": 92,
                  "weekStart": "2026-03-22",
                },
                {
                  "value": 89,
                  "weekStart": "2026-03-29",
                },
                {
                  "value": 87,
                  "weekStart": "2026-04-05",
                },
                {
                  "value": 87,
                  "weekStart": "2026-04-12",
                },
                {
                  "value": 82,
                  "weekStart": "2026-04-19",
                },
                {
                  "value": 86,
                  "weekStart": "2026-04-26",
                },
                {
                  "value": 95,
                  "weekStart": "2026-05-03",
                },
                {
                  "value": 86,
                  "weekStart": "2026-05-10",
                },
                {
                  "value": 85,
                  "weekStart": "2026-05-17",
                },
                {
                  "value": 85,
                  "weekStart": "2026-05-24",
                },
                {
                  "value": 84,
                  "weekStart": "2026-05-31",
                },
                {
                  "value": 84,
                  "weekStart": "2026-06-07",
                },
                {
                  "value": 82,
                  "weekStart": "2026-06-14",
                },
                {
                  "value": 84,
                  "weekStart": "2026-06-21",
                },
                {
                  "value": 83,
                  "weekStart": "2026-06-28",
                },
                {
                  "value": 81,
                  "weekStart": "2026-07-05",
                },
                {
                  "value": 83,
                  "weekStart": "2026-07-12",
                },
                {
                  "value": 84,
                  "weekStart": "2026-07-19",
                },
                {
                  "value": 85,
                  "weekStart": "2026-07-26",
                },
                {
                  "value": 86,
                  "weekStart": "2026-08-02",
                },
                {
                  "value": 92,
                  "weekStart": "2026-08-09",
                },
                {
                  "value": 91,
                  "weekStart": "2026-08-16",
                },
                {
                  "value": 84,
                  "weekStart": "2026-08-23",
                },
                {
                  "value": 80,
                  "weekStart": "2026-08-30",
                },
                {
                  "value": 83,
                  "weekStart": "2026-09-06",
                },
                {
                  "value": 82,
                  "weekStart": "2026-09-13",
                },
                {
                  "value": 92,
                  "weekStart": "2026-09-20",
                },
                {
                  "value": 84,
                  "weekStart": "2026-09-27",
                },
                {
                  "value": 80,
                  "weekStart": "2026-10-04",
                },
                {
                  "value": 87,
                  "weekStart": "2026-10-11",
                },
                {
                  "value": 82,
                  "weekStart": "2026-10-18",
                },
                {
                  "value": 80,
                  "weekStart": "2026-10-25",
                },
                {
                  "value": 92,
                  "weekStart": "2026-11-01",
                },
                {
                  "value": 79,
                  "weekStart": "2026-11-08",
                },
                {
                  "value": 82,
                  "weekStart": "2026-11-15",
                },
                {
                  "value": 81,
                  "weekStart": "2026-11-22",
                },
                {
                  "value": 83,
                  "weekStart": "2026-11-29",
                },
                {
                  "value": 85,
                  "weekStart": "2026-12-06",
                },
                {
                  "value": 83,
                  "weekStart": "2026-12-13",
                },
                {
                  "value": 82,
                  "weekStart": "2026-12-20",
                },
              ],
            },
          },
          "productId": "P-WINDOW-2",
        },
        {
          "asOf": "2026-12-21",
          "forecast": {
            "forecast": {
              "annualDaily": 0.7209302758904924,
              "correctedDaily": 0.7149820481873062,
              "correction": {
                "factor": 0.9630700778642936,
                "state": "ok",
              },
              "regularDaily": 0.7423987772238257,
              "saleWeeksUnpriced": true,
            },
            "trend": {
              "fetchedAt": "2026-12-26T05:30:35.669Z",
              "state": "ok",
              "term": "漫画",
              "weeks": [
                {
                  "value": 100,
                  "weekStart": "2025-12-28",
                },
                {
                  "value": 96,
                  "weekStart": "2026-01-04",
                },
                {
                  "value": 93,
                  "weekStart": "2026-01-11",
                },
                {
                  "value": 90,
                  "weekStart": "2026-01-18",
                },
                {
                  "value": 93,
                  "weekStart": "2026-01-25",
                },
                {
                  "value": 96,
                  "weekStart": "2026-02-01",
                },
                {
                  "value": 90,
                  "weekStart": "2026-02-08",
                },
                {
                  "value": 91,
                  "weekStart": "2026-02-15",
                },
                {
                  "value": 92,
                  "weekStart": "2026-02-22",
                },
                {
                  "value": 90,
                  "weekStart": "2026-03-01",
                },
                {
                  "value": 84,
                  "weekStart": "2026-03-08",
                },
                {
                  "value": 86,
                  "weekStart": "2026-03-15",
                },
                {
                  "value": 92,
                  "weekStart": "2026-03-22",
                },
                {
                  "value": 89,
                  "weekStart": "2026-03-29",
                },
                {
                  "value": 87,
                  "weekStart": "2026-04-05",
                },
                {
                  "value": 87,
                  "weekStart": "2026-04-12",
                },
                {
                  "value": 82,
                  "weekStart": "2026-04-19",
                },
                {
                  "value": 86,
                  "weekStart": "2026-04-26",
                },
                {
                  "value": 95,
                  "weekStart": "2026-05-03",
                },
                {
                  "value": 86,
                  "weekStart": "2026-05-10",
                },
                {
                  "value": 85,
                  "weekStart": "2026-05-17",
                },
                {
                  "value": 85,
                  "weekStart": "2026-05-24",
                },
                {
                  "value": 84,
                  "weekStart": "2026-05-31",
                },
                {
                  "value": 84,
                  "weekStart": "2026-06-07",
                },
                {
                  "value": 82,
                  "weekStart": "2026-06-14",
                },
                {
                  "value": 84,
                  "weekStart": "2026-06-21",
                },
                {
                  "value": 83,
                  "weekStart": "2026-06-28",
                },
                {
                  "value": 81,
                  "weekStart": "2026-07-05",
                },
                {
                  "value": 83,
                  "weekStart": "2026-07-12",
                },
                {
                  "value": 84,
                  "weekStart": "2026-07-19",
                },
                {
                  "value": 85,
                  "weekStart": "2026-07-26",
                },
                {
                  "value": 86,
                  "weekStart": "2026-08-02",
                },
                {
                  "value": 92,
                  "weekStart": "2026-08-09",
                },
                {
                  "value": 91,
                  "weekStart": "2026-08-16",
                },
                {
                  "value": 84,
                  "weekStart": "2026-08-23",
                },
                {
                  "value": 80,
                  "weekStart": "2026-08-30",
                },
                {
                  "value": 83,
                  "weekStart": "2026-09-06",
                },
                {
                  "value": 82,
                  "weekStart": "2026-09-13",
                },
                {
                  "value": 92,
                  "weekStart": "2026-09-20",
                },
                {
                  "value": 84,
                  "weekStart": "2026-09-27",
                },
                {
                  "value": 80,
                  "weekStart": "2026-10-04",
                },
                {
                  "value": 87,
                  "weekStart": "2026-10-11",
                },
                {
                  "value": 82,
                  "weekStart": "2026-10-18",
                },
                {
                  "value": 80,
                  "weekStart": "2026-10-25",
                },
                {
                  "value": 92,
                  "weekStart": "2026-11-01",
                },
                {
                  "value": 79,
                  "weekStart": "2026-11-08",
                },
                {
                  "value": 82,
                  "weekStart": "2026-11-15",
                },
                {
                  "value": 81,
                  "weekStart": "2026-11-22",
                },
                {
                  "value": 83,
                  "weekStart": "2026-11-29",
                },
                {
                  "value": 85,
                  "weekStart": "2026-12-06",
                },
                {
                  "value": 83,
                  "weekStart": "2026-12-13",
                },
                {
                  "value": 82,
                  "weekStart": "2026-12-20",
                },
              ],
            },
          },
          "productId": "P-WINDOW-3",
        },
      ]
    `);
  });
});

describe("D1-backed one-year forecast pinning", () => {
  beforeAll(async () => {
    const storesTable = await database.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='stores'").first<{ name: string }>();
    if (!storesTable) await applyAllMigrations();
    await database.batch([
      "INSERT INTO stores(id,name,tenant_id,org_unit_id) VALUES('S-PIN','Pin Store',?,'OU-PIN')",
      "INSERT INTO store_departments(store_id,department,tenant_id,org_unit_id) VALUES('S-PIN','book',?,'OU-PIN-book')",
      "INSERT INTO products(id,name,code,jan,department,condition,price,lead_time_days,safety_stock,target_stock,net_trend_term,tenant_id) VALUES('P-PIN','Pin Product','C-PIN','J-PIN','book','new',100,2,2,20,'漫画',?)",
      "INSERT INTO products(id,name,code,jan,department,condition,price,lead_time_days,safety_stock,target_stock,tenant_id) VALUES('P-PIN-NONE','No Sales Product','C-PIN-NONE','J-PIN-NONE','book','new',100,2,2,20,?)",
      "INSERT INTO stock_snapshots(store_id,product_id,on_hand,in_transit,on_order,as_of,tenant_id) VALUES('S-PIN','P-PIN',5,0,0,'2026-12-20',?)",
      "INSERT INTO stock_snapshots(store_id,product_id,on_hand,in_transit,on_order,as_of,tenant_id) VALUES('S-PIN','P-PIN-NONE',5,0,0,'2026-12-20',?)",
      "INSERT INTO alerts(id,kind,product_id,store_id,status,created_at,tenant_id) VALUES('A-PIN','reorder-point-breach','P-PIN','S-PIN','未対応','2026-12-20',?)",
    ].map((statement) => database.prepare(statement).bind(...Array((statement.match(/\?/g) ?? []).length).fill(tenantId))));
    const databaseDeps = new D1Deps(database, tenantId);
    await databaseDeps.stock.upsert({ storeId: "S-PIN", productId: "P-PIN", onHand: 5, inTransit: 0, onOrder: 0, asOf: "2026-12-20" });
    await databaseDeps.stock.upsert({ storeId: "S-PIN", productId: "P-PIN-NONE", onHand: 5, inTransit: 0, onOrder: 0, asOf: "2026-12-20" });
    const sales = [
      ["2025-12-20", 1, 100], ["2025-12-21", 2, 100], ["2025-12-29", 2, 160], ["2026-01-01", 3, 240],
      ["2026-01-05", 4, 400], ["2026-02-28", 3, 300], ["2026-03-02", 6, null], ["2026-10-30", 7, 700],
      ["2026-11-22", 11, 1100], ["2026-12-01", 8, 800], ["2026-12-20", 9, 900],
    ] as const;
    for (const [soldOn, quantity, amount] of sales) await databaseDeps.sales.upsert({ storeId: "S-PIN", productId: "P-PIN", soldOn, quantity, amount });
  });

  it("pins alert demand, reorder point, stock days, and both four-week totals", async () => {
    const response = await handleApi(request("/api/alerts?storeId=S-PIN&asOf=2026-12-20"), createDeps({ DB: database, ASSETS: { fetch: async () => new Response() } }, tenantId), undefined, true, false, true);
    const alert = (await response.json() as Record<string, unknown>[])[0];
    expect(alert).toMatchObject({ recent4WeeksSales: 17, previous4WeeksSales: 18, stockDays: null, reorderBreakdown: { dailyDemand: 0.1585364989140921, reorderPoint: 10.603702238534307, safetyStock: 8.384191253737018, targetStock: 11.713457730932952 } });
  });

  it("matches product target stock to the alert target for trend-corrected sale weeks", async () => {
    const deps = createDeps({ DB: database, ASSETS: { fetch: async () => new Response() } }, tenantId);
    const call = (path: string) => handleApi(request(path), deps, undefined, true, false, true);
    const alerts = await (await call("/api/alerts?storeId=S-PIN&asOf=2026-12-20")).json() as Array<{ productId: string; reorderBreakdown?: { targetStock: number } }>;
    const product = await (await call("/api/products/P-PIN?asOf=2026-12-20")).json() as { targetStock: number };
    const matching = alerts.filter((alert) => alert.productId === "P-PIN" && alert.reorderBreakdown);
    expect(matching).toHaveLength(1);
    expect(product.targetStock).toBe(matching.reduce((sum, alert) => sum + alert.reorderBreakdown!.targetStock, 0));
  });

  it("retains one-year sales after reading the product", async () => {
    const deps = createDeps({ DB: database, ASSETS: { fetch: async () => new Response() } }, tenantId);
    await deps.products.get("P-PIN");
    expect(await deps.sales.list(undefined, "P-PIN")).toContainEqual({ storeId: "S-PIN", productId: "P-PIN", soldOn: "2026-03-02", quantity: 6, amount: null });
  });

  it("pins product forecast values for priced, sale, unpriced, and no-sales windows", async () => {
    const deps = createDeps({ DB: database, ASSETS: { fetch: async () => new Response() } }, tenantId);
    const forecast = await (await handleApi(request("/api/products/P-PIN/demand-forecast?asOf=2026-12-20"), deps, undefined, true, false, true)).json() as Record<string, unknown>;
    const noSales = await (await handleApi(request("/api/products/P-PIN-NONE/demand-forecast?asOf=2026-12-20"), deps, undefined, true, false, true)).json() as Record<string, unknown>;
    expect(forecast.forecast).toEqual({ annualDaily: 0.18910007107504742, regularDaily: 0.16461574558069858, saleWeeksUnpriced: true, correction: { state: "ok", factor: 0.9630700778642936 }, correctedDaily: 0.1585364989140921 });
    expect(noSales.forecast).toMatchObject({ annualDaily: 0, regularDaily: 0, saleWeeksUnpriced: false, correctedDaily: 0 });
  });

  it("uses the same daily demand when no weeks are on sale", async () => {
    await database.prepare("INSERT INTO products(id,name,code,jan,department,condition,price,lead_time_days,safety_stock,target_stock,net_trend_term,tenant_id) VALUES('P-PIN-REGULAR','Regular','C-PIN-REGULAR','J-PIN-REGULAR','book','new',100,2,2,20,'漫画',?)").bind(tenantId).run();
    const writer = new D1Deps(database, tenantId);
    await writer.sales.upsert({ storeId: "S-PIN", productId: "P-PIN-REGULAR", soldOn: "2026-11-03", quantity: 3, amount: 300 });
    await writer.sales.upsert({ storeId: "S-PIN", productId: "P-PIN-REGULAR", soldOn: "2026-12-01", quantity: 2, amount: 200 });
    const deps = createDeps({ DB: database, ASSETS: { fetch: async () => new Response() } }, tenantId);
    const result = await (await handleApi(request("/api/products/P-PIN-REGULAR/demand-forecast?asOf=2026-12-20"), deps, undefined, true, false, true)).json() as { forecast: { annualDaily: number; regularDaily: number; correctedDaily: number; saleWeeksUnpriced: boolean } };
    expect(result.forecast.annualDaily).toBeCloseTo(0.1, 12);
    expect(result.forecast.regularDaily).toBeCloseTo(0.1, 12);
    expect(result.forecast.correctedDaily).toBeCloseTo(0.1 * 0.9630700778642936, 12);
    expect(result.forecast.saleWeeksUnpriced).toBe(false);
  });

});
