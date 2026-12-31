import { env } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { handleApi } from "../adapter/http/router";
import { createDeps } from "../composition";

type MigrationMap = Record<string, string>;
declare global { interface ImportMeta { glob: (pattern: string, options: { query: string; import: "default"; eager: true }) => MigrationMap } }

const migrations = import.meta.glob("../../../migrations/*.sql", { query: "?raw", import: "default", eager: true });
const database = env.DB;
const request = (path: string) => new Request(`https://test.local${path}`);
const applyMigration = async (sql: string) => {
  const statements = sql.split(";").map((value) => value.trim()).filter(Boolean);
  for (let index = 0; index < statements.length; index += 50)
    await database.batch(statements.slice(index, index + 50).map((statement) => database.prepare(statement)));
};
const call = async (path: string) => (await handleApi(request(path), createDeps({ DB: database, ASSETS: { fetch: async () => new Response() } }),)).json();

describe("current API reads before asOf", () => {
  beforeAll(async () => {
    const files = Object.entries(migrations).filter(([path]) => /\/00\d\d_[^/]+\.sql$/.test(path)).sort(([left], [right]) => left.localeCompare(right));
    for (const [, sql] of files) await applyMigration(sql);
    await database.batch([
      "DELETE FROM alerts",
      "DELETE FROM sales_daily",
      "DELETE FROM stock_snapshots",
      "DELETE FROM store_departments",
      "DELETE FROM stores",
      "DELETE FROM products",
      "INSERT INTO stores(id,name,tenant_id,org_unit_id) VALUES('S-CHAR','Characterization Store','T-SAMPLE','OU-S-CHAR')",
      "INSERT INTO store_departments(store_id,department,tenant_id,org_unit_id) VALUES('S-CHAR','book','T-SAMPLE','OU-S-CHAR-book')",
      "INSERT INTO products(id,name,code,jan,department,condition,price,lead_time_days,safety_stock,target_stock,tenant_id) VALUES('P-CHAR','Characterization Product','C-CHAR','J-CHAR','本・コミック','new',100,2,1,10,'T-SAMPLE')",
      "INSERT INTO stock_snapshots(store_id,product_id,on_hand,in_transit,on_order,as_of,tenant_id) VALUES('S-CHAR','P-CHAR',7,2,1,'2026-12-20','T-SAMPLE')",
    ].map((statement) => database.prepare(statement)));
  });

  it("pins today's read responses", async () => {
    const responses = {
      products: await call("/api/products"),
      product: await call("/api/products/P-001"),
      alerts: await call("/api/alerts"),
      summary: await call("/api/alerts/summary"),
      stores: await call("/api/stores"),
      store: await call("/api/stores/S-001"),
      overview: await call("/api/overview"),
    };
    expect(responses).toEqual({
      products: [{ id: "P-CHAR", name: "Characterization Product", code: "C-CHAR", jan: "J-CHAR", department: "本・コミック", condition: "new", price: 100, leadTimeDays: 7, safetyStock: 0, targetStock: 0, netTrendTerm: null, tradeTerm: null, unitCost: null, returnDeadline: null, marketPrice: null, marketSource: null, marketDate: null, stock: 7, monthlySales: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], salesMonths: ["2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"], averageDailySales: 0, sellThroughRate: 0, stockByStore: [{ storeId: "S-CHAR", onHand: 7, targetStock: 10 }] }],
      product: { error: "Not found" },
      alerts: [],
      summary: { sellThroughRate: 0, crossRatio: 0, productsWithoutCostCount: 1, stockoutRate: null },
      stores: [{ id: "S-CHAR", name: "Characterization Store", departments: ["本・コミック"], departmentDetails: [{ key: "book", name: "本・コミック", newStockDays: null, usedStockDays: null }], stockDaysMedian: null, unhandledAlertCount: 0 }],
      store: { error: "Not found" },
      overview: { error: "Not found" },
    });
    expect(Object.keys(responses.products[0])).not.toEqual(expect.arrayContaining(["asOf", "forecastSalesQuantity", "actualSalesAfterAsOf", "forecastDifference"]));
  });
});
