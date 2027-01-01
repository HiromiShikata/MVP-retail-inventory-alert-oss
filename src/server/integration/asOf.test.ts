import { env } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { D1Deps } from "../adapter/d1";
import { handleApi } from "../adapter/http/router";
import { scopeDeps } from "../adapter/http/scopedDeps";
import { createDeps } from "../composition";
import { forecastDailyDemand, monthlyDailyRates, regularDemandDaysByMonth } from "../domain/demandPlanning";
import { googleTrendsSearchTermOf } from "../domain/googleTrendsTerm";
import { trendCorrection } from "../domain/salesTrend";
import type { AccessContext } from "../usecases/accessContext";
import { stockAsOf } from "../domain/stockMovements";

type MigrationMap = Record<string, string>;
type MovementRow = { tenant_id: string; store_id: string; product_id: string; occurred_on: string; kind: string; on_hand_delta: number; in_transit_delta: number; on_order_delta: number };
declare global { interface ImportMeta { glob: (pattern: string, options: { query: string; import: "default"; eager: true }) => MigrationMap } }

const migrations = import.meta.glob("../../../migrations/*.sql", { query: "?raw", import: "default", eager: true });
const database = env.DB;
const workerEnv = { DB: database, ASSETS: { fetch: async () => new Response() }, DEMAND_FORECAST_ENABLED: "true" };
const tenantId = "T-SAMPLE";
const request = (path: string) => new Request(`https://test.local${path}`);
const deps = () => createDeps(workerEnv);
const applyMigration = async (sql: string) => {
  const statements = sql.split(";").map((value) => value.trim()).filter(Boolean);
  for (let index = 0; index < statements.length; index += 50)
    await database.batch(statements.slice(index, index + 50).map((statement) => database.prepare(statement)));
};
const call = async (path: string) => handleApi(request(path), deps(), undefined, undefined, undefined, true);

describe("asOf API acceptance", () => {
  beforeAll(async () => {
    const files = Object.entries(migrations).filter(([path]) => /\/00\d\d_[^/]+\.sql$/.test(path)).sort(([left], [right]) => left.localeCompare(right));
    for (const [, sql] of files) await applyMigration(sql);
    const trendFetchedAt = "2026-12-31T00:00:00.000Z";
    const trendWeeks = Array.from({ length: 52 }, (_, index): [string, number, string] => [
      new Date(Date.parse("2025-12-21T00:00:00.000Z") + index * 7 * 86400000).toISOString().slice(0, 10),
      (index * 17 + 23) % 101,
      trendFetchedAt,
    ]);
    await database.batch([
      database.prepare("DELETE FROM google_trends_weekly WHERE search_term='漫画'"),
      ...trendWeeks.map(([weekStart, value]) => database.prepare("INSERT INTO google_trends_weekly(search_term, week_start, value, fetched_at) VALUES ('漫画', ?, ?, ?)").bind(weekStart, value, trendFetchedAt)),
      database.prepare("INSERT OR REPLACE INTO google_trends_term_series(search_term, weeks_json) VALUES ('漫画', ?)").bind(JSON.stringify(trendWeeks)),
    ]);
    await database.batch([
      "DELETE FROM alerts",
      "DELETE FROM sales_daily_weekday",
      "DELETE FROM sales_daily",
      "DELETE FROM stock_snapshots",
      "DELETE FROM store_departments",
      "DELETE FROM stores",
      "DELETE FROM products",
      "INSERT INTO stores(id,name,tenant_id,org_unit_id) VALUES('S-ASOF','As Of Store',?, 'OU-ASOF')",
      "INSERT INTO store_departments(store_id,department,tenant_id,org_unit_id) VALUES('S-ASOF','book',?, 'OU-ASOF-book')",
      "INSERT INTO products(id,name,code,jan,department,condition,price,lead_time_days,safety_stock,target_stock,tenant_id) VALUES('P-ASOF','As Of Product','C-ASOF','J-ASOF','本・コミック','new',100,2,1,10,?)",
      "INSERT INTO stock_snapshots(store_id,product_id,on_hand,in_transit,on_order,as_of,tenant_id) VALUES('S-ASOF','P-ASOF',10,0,0,'2026-11-01',?)",
      "INSERT INTO sales_daily(store_id,product_id,sold_on,quantity,tenant_id) VALUES('S-ASOF','P-ASOF','2026-11-10',4,?)",
      "INSERT INTO sales_daily(store_id,product_id,sold_on,quantity,tenant_id) VALUES('S-ASOF','P-ASOF','2026-12-20',6,?)",
      "INSERT INTO alerts(id,kind,product_id,store_id,status,created_at,tenant_id) VALUES('A-ASOF','reorder-point-breach','P-ASOF','S-ASOF','対応中','2026-12-01',?)",
    ].map((statement) => {
      const binds = [tenantId, tenantId, tenantId, tenantId, tenantId, tenantId];
      return database.prepare(statement).bind(...(statement.includes("?") ? binds.splice(0, (statement.match(/\?/g) ?? []).length) : []));
    }));
    const databaseDeps = new D1Deps(database, tenantId);
    await databaseDeps.sales.upsert({ storeId: "S-ASOF", productId: "P-ASOF", soldOn: "2026-11-10", quantity: 4 });
    await databaseDeps.sales.upsert({ storeId: "S-ASOF", productId: "P-ASOF", soldOn: "2026-12-20", quantity: 6 });
  });

  it("creates one opening movement when migration 0019 backfills a snapshot", async () => {
    const migration = migrations["../../../migrations/0019_stock_movements.sql"];
    expect(migration).toBeDefined();
    await applyMigration(migration);
    const rows = (await database.prepare("SELECT tenant_id,store_id,product_id,occurred_on,kind,on_hand_delta,in_transit_delta,on_order_delta FROM stock_movements WHERE store_id='S-ASOF' AND product_id='P-ASOF'").all<MovementRow>()).results;
    expect(rows).toEqual([{ tenant_id: tenantId, store_id: "S-ASOF", product_id: "P-ASOF", occurred_on: "2026-11-01", kind: "opening", on_hand_delta: 10, in_transit_delta: 0, on_order_delta: 0 }]);
  });

  it.each([
    "/api/products?asOf=2026-02-30",
    "/api/products/P-ASOF?asOf=text",
    "/api/alerts?asOf=2026/12/01",
    "/api/alerts/summary?asOf=2026-1-1",
    "/api/stores?asOf=2026-02-30",
    "/api/stores/S-ASOF?asOf=text",
    "/api/overview?asOf=2026/12/01",
  ])("rejects invalid asOf on %s", async (path) => {
    const response = await call(path);
    expect(response.status).toBe(400);
    expect(typeof (await response.json() as { error?: unknown }).error).toBe("string");
  });

  it("keeps omitted-asOf product responses compatible with the current shape", async () => {
    const response = await call("/api/products");
    const products = await response.json() as Record<string, unknown>[];
    expect(products[0]).toMatchObject({ id: "P-ASOF", stock: 10, monthlySales: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 4, 6] });
    expect(Object.keys(products[0] ?? {})).not.toEqual(expect.arrayContaining(["asOf", "forecastSalesQuantity", "actualSalesAfterAsOf", "forecastDifference"]));
  });

  it("returns the 90-day forecast from the alerts daily demand for product detail and list", async () => {
    const response = await call("/api/products/P-ASOF?asOf=2026-12-01");
    const product = await response.json() as Record<string, unknown>;
    const dailyDemand = forecastDailyDemand(monthlyDailyRates([{ soldOn: "2026-11-10", quantity: 4 }], "2026-12-01")).dailyDemand;
    const productRow = await database.prepare("SELECT department, net_trend_term netTrendTerm FROM products WHERE id=?").bind("P-ASOF").first<{ department: string; netTrendTerm: string | null }>();
    const categoryTerms = (await database.prepare("SELECT category, search_term searchTerm FROM google_trends_category_terms").all<{ category: string; searchTerm: string }>()).results;
    const searchTerm = googleTrendsSearchTermOf({ netTrendTerm: productRow?.netTrendTerm, category: productRow?.department ?? "" }, categoryTerms);
    expect(searchTerm).not.toBeNull();
    const trendRows = (await database.prepare("SELECT week_start weekStart, value FROM google_trends_weekly WHERE search_term=?").bind(searchTerm)).all<{ weekStart: string; value: number }>();
    const correction = trendCorrection((await trendRows).results, "2026-12-01", regularDemandDaysByMonth([{ soldOn: "2026-11-10", quantity: 4 }], new Set(), "2026-12-01"));
    expect(correction.state).toBe("ok");
    if (correction.state !== "ok") throw new Error("Expected Google Trends correction data");
    expect(correction.factor).not.toBe(1);
    expect(product).toMatchObject({ asOf: "2026-12-01", forecastSalesQuantity: dailyDemand * correction.factor * 90, actualSalesAfterAsOf: 6, forecastDifference: null, stock: 10 });
    const alerts = await (await call("/api/alerts?asOf=2026-12-01")).json() as { productId: string; stockDays: number | null }[];
    const asOfAlert = alerts.find((alert) => alert.productId === "P-ASOF");
    expect(asOfAlert?.stockDays).not.toBeNull();
    expect((product.forecastSalesQuantity as number) / 90).toBe(dailyDemand * correction.factor);
    expect(product.monthlySales).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 4, 0]);
    const products = await (await call("/api/products?asOf=2026-12-01")).json() as Record<string, unknown>[];
    expect(products[0]).toMatchObject({ id: "P-ASOF", asOf: "2026-12-01", actualSalesAfterAsOf: 6 });
  });

  it("does not persist or return handled alerts for an asOf read", async () => {
    const before = await database.prepare("SELECT COUNT(*) AS count FROM alerts").first<{ count: number }>();
    const response = await call("/api/alerts?asOf=2026-12-01");
    const alerts = await response.json() as { status: string }[];
    const after = await database.prepare("SELECT COUNT(*) AS count FROM alerts").first<{ count: number }>();
    expect(after?.count).toBe(before?.count);
    expect(alerts.length).toBeGreaterThan(0);
    expect(alerts.every((alert) => alert.status === "未対応")).toBe(true);
    expect(await (await call("/api/alerts/summary?asOf=2026-12-01")).json()).toEqual({ sellThroughRate: 0.2857142857142857, crossRatio: 0.4, productsWithoutCostCount: 1, stockoutRate: 0 });
  });

  it("returns the same product fields at asOf as today and only the requested store's products", async () => {
    const products = await (await call("/api/products?asOf=2026-12-01&storeId=S-ASOF")).json() as Record<string, unknown>[];
    expect(products).toHaveLength(1);
    expect(products[0]).toMatchObject({ id: "P-ASOF", unitCost: null });
    expect(products[0]).toHaveProperty("leadTimeDays");
    expect(products[0]).toHaveProperty("targetStock");
    expect(products[0]).toHaveProperty("safetyStock");
    expect(await (await call("/api/products?asOf=2026-12-01&storeId=S-NONE")).json()).toEqual([]);
  });

  it("limits stores and overview calculations to dated data at asOf", async () => {
    const stores = await (await call("/api/stores?asOf=2026-12-01")).json() as Record<string, unknown>[];
    const store = await (await call("/api/stores/S-ASOF?asOf=2026-12-01")).json() as Record<string, unknown>;
    const overview = await (await call("/api/overview?asOf=2026-12-01")).json() as Record<string, unknown>;
    expect(stores[0]).toMatchObject({ id: "S-ASOF", departmentDetails: [{ key: "book", newStockDays: 913 }] });
    expect(store).toMatchObject({ id: "S-ASOF", departmentDetails: [{ key: "book", newStockDays: 913 }] });
    expect(overview).not.toEqual({ qualifies: false, nodes: [] });
  });

  it("preserves successive absolute stock writes as dated movements", async () => {
    await database.batch([
      "INSERT INTO stock_snapshots(store_id,product_id,on_hand,in_transit,on_order,as_of,tenant_id) VALUES('S-HISTORY','P-HISTORY',10,0,0,'2026-11-01',?)",
      "INSERT INTO stock_movements(tenant_id,store_id,product_id,occurred_on,kind,on_hand_delta,in_transit_delta,on_order_delta) VALUES(?,'S-HISTORY','P-HISTORY','2026-11-01','opening',10,0,0)",
    ].map((statement) => database.prepare(statement).bind(tenantId)));
    const stock = new D1Deps(database, tenantId).stock;
    await stock.upsert({ storeId: "S-HISTORY", productId: "P-HISTORY", onHand: 5, inTransit: 0, onOrder: 0, asOf: "2026-11-15" });
    await stock.upsert({ storeId: "S-HISTORY", productId: "P-HISTORY", onHand: 8, inTransit: 0, onOrder: 0, asOf: "2026-12-01" });
    const rows = (await database.prepare("SELECT occurred_on,kind,on_hand_delta FROM stock_movements WHERE store_id='S-HISTORY' AND product_id='P-HISTORY' ORDER BY rowid").all<{ occurred_on: string; kind: string; on_hand_delta: number }>()).results;
    expect(rows).toEqual([
      { occurred_on: "2026-11-01", kind: "opening", on_hand_delta: 10 },
      { occurred_on: "2026-11-15", kind: "adjustment", on_hand_delta: -5 },
      { occurred_on: "2026-12-01", kind: "adjustment", on_hand_delta: 3 },
    ]);
    const movements = await new D1Deps(database, tenantId).stockMovements.list("S-HISTORY", "P-HISTORY");
    expect(stockAsOf(movements.filter((movement) => movement.occurredOn <= "2026-11-20"), "2026-11-20")).toEqual([{ storeId: "S-HISTORY", productId: "P-HISTORY", onHand: 5, inTransit: 0, onOrder: 0, asOf: "2026-11-20" }]);
    expect(stockAsOf(movements, "2026-12-01")).toEqual([{ storeId: "S-HISTORY", productId: "P-HISTORY", onHand: 8, inTransit: 0, onOrder: 0, asOf: "2026-12-01" }]);
    const total = await database.prepare("SELECT SUM(on_hand_delta) AS total FROM stock_movements WHERE store_id='S-HISTORY' AND product_id='P-HISTORY'").first<{ total: number }>();
    expect(total?.total).toBe(8);
  });

  it("does not fall back to current stock before the first movement", async () => {
    await database.batch([
      "INSERT INTO stores(id,name,tenant_id,org_unit_id) VALUES('S-BEFORE','Before As Of Store',?, 'OU-BEFORE')",
      "INSERT INTO store_departments(store_id,department,tenant_id,org_unit_id) VALUES('S-BEFORE','book',?, 'OU-BEFORE-book')",
      "INSERT INTO products(id,name,code,jan,department,condition,price,lead_time_days,safety_stock,target_stock,tenant_id) VALUES('P-BEFORE','Before As Of Product','C-BEFORE','J-BEFORE','本・コミック','new',100,2,1,10,?)",
      "INSERT INTO stock_snapshots(store_id,product_id,on_hand,in_transit,on_order,as_of,tenant_id) VALUES('S-BEFORE','P-BEFORE',9,0,0,'2026-11-01',?)",
    ].map((statement) => database.prepare(statement).bind(tenantId)));
    const product = await (await call("/api/products/P-BEFORE?asOf=2026-10-01")).json() as { stock: number; stockByStore?: { storeId: string; onHand: number }[] };
    expect(product.stock).toBe(0);
    expect(product.stockByStore ?? []).not.toEqual(expect.arrayContaining([expect.objectContaining({ storeId: "S-BEFORE", onHand: 9 })]));
    await database.prepare("INSERT INTO stock_movements(tenant_id,store_id,product_id,occurred_on,kind,on_hand_delta,in_transit_delta,on_order_delta) VALUES(?,'S-OTHER','P-OTHER','2026-09-01','opening',20,0,0)").bind(tenantId).run();
    const productWithOtherPairMovement = await (await call("/api/products/P-BEFORE?asOf=2026-10-01")).json() as { stock: number };
    expect(productWithOtherPairMovement.stock).toBe(0);
  });

  it("computes overview low-stock counts from movements at asOf", async () => {
    await database.batch([
      "INSERT INTO stores(id,name,tenant_id,org_unit_id) VALUES('S-OVERVIEW','Overview As Of Store',?, 'OU-OVERVIEW')",
      "INSERT INTO store_departments(store_id,department,tenant_id,org_unit_id) VALUES('S-OVERVIEW','book',?, 'OU-OVERVIEW-book')",
      "INSERT INTO org_units(id,tenant_id,parent_id,name,kind) VALUES('OU-OVERVIEW',?,'OU-T-SAMPLE','Overview As Of Store','店舗')",
      "INSERT INTO org_units(id,tenant_id,parent_id,name,kind) VALUES('OU-OVERVIEW-book',?,'OU-OVERVIEW','book','部署')",
      "INSERT INTO products(id,name,code,jan,department,condition,price,lead_time_days,safety_stock,target_stock,tenant_id) VALUES('P-OVERVIEW','Overview As Of Product','C-OVERVIEW','J-OVERVIEW','本・コミック','new',100,2,5,10,?)",
      "INSERT INTO stock_snapshots(store_id,product_id,on_hand,in_transit,on_order,as_of,tenant_id) VALUES('S-OVERVIEW','P-OVERVIEW',12,0,0,'2026-12-20',?)",
      "INSERT INTO stock_movements(tenant_id,store_id,product_id,occurred_on,kind,on_hand_delta,in_transit_delta,on_order_delta) VALUES(?,'S-OVERVIEW','P-OVERVIEW','2026-11-01','opening',2,0,0)",
      "INSERT INTO stock_movements(tenant_id,store_id,product_id,occurred_on,kind,on_hand_delta,in_transit_delta,on_order_delta) VALUES(?,'S-OVERVIEW','P-OVERVIEW','2026-12-20','purchase',10,0,0)",
    ].map((statement) => database.prepare(statement).bind(tenantId)));
    await new D1Deps(database, tenantId).sales.upsert({ storeId: "S-OVERVIEW", productId: "P-OVERVIEW", soldOn: "2026-11-01", quantity: 10 });
    await new D1Deps(database, tenantId).sales.upsert({ storeId: "S-OVERVIEW", productId: "P-OVERVIEW", soldOn: "2026-12-01", quantity: 10 });
    const early = await (await call("/api/overview?asOf=2026-11-20")).json() as { qualifies: boolean; nodes: { id: string; lowStockCount: number }[] };
    const late = await (await call("/api/overview?asOf=2026-12-20")).json() as { qualifies: boolean; nodes: { id: string; lowStockCount: number }[] };
    expect(early).not.toEqual({ qualifies: false, nodes: [] });
    expect(early.nodes.find((node) => node.id === "OU-OVERVIEW")?.lowStockCount).toBe(1);
    expect(late.nodes.find((node) => node.id === "OU-OVERVIEW")?.lowStockCount).toBe(0);
  });

  it.each([
    { name: "sale", kind: "sale" as const, quantity: 3, expected: -3 },
    { name: "purchase", kind: "purchase" as const, quantity: 5, expected: 5 },
  ])("appends a $name movement through applyImportLine", async ({ kind, quantity, expected }) => {
    const result = await new D1Deps(database, tenantId).imports.applyImportLine({ sourceKey: `ASOF-${kind}`, format: kind === "sale" ? "yayoi-sales" : "yayoi-purchase", importedAt: "2026-12-24T00:00:00Z", storeId: "S-ASOF", productId: "P-ASOF", date: "2026-12-24", orderedOn: "2026-12-24", kind, quantity });
    expect(result).toBe("applied");
    const row = await database.prepare("SELECT kind,on_hand_delta FROM stock_movements WHERE store_id='S-ASOF' AND product_id='P-ASOF' ORDER BY rowid DESC LIMIT 1").first<{ kind: string; on_hand_delta: number }>();
    expect(row).toEqual({ kind, on_hand_delta: expected });
  });

  it("reflects a sale imported through applyImportLine from its date in as-of stock", async () => {
    const stockBeforeSale = (await (await call("/api/products/P-ASOF?asOf=2026-12-21")).json() as { stock: number }).stock;
    await new D1Deps(database, tenantId).imports.applyImportLine({ sourceKey: "ASOF-e2e-sale", format: "yayoi-sales", importedAt: "2026-12-24T00:00:00Z", storeId: "S-ASOF", productId: "P-ASOF", date: "2026-12-22", orderedOn: "2026-12-22", kind: "sale", quantity: 3 });
    const stockBeforeSaleDate = (await (await call("/api/products/P-ASOF?asOf=2026-12-21")).json() as { stock: number }).stock;
    const stockAfterSaleDate = (await (await call("/api/products/P-ASOF?asOf=2026-12-23")).json() as { stock: number }).stock;
    expect(stockBeforeSaleDate).toBe(stockBeforeSale);
    expect(stockAfterSaleDate).toBe(stockBeforeSale - 3);
  });

  it("appends an adjustment movement when an absolute stock write changes on hand", async () => {
    await database.batch([
      "DELETE FROM stock_movements WHERE tenant_id=? AND store_id='S-ASOF' AND product_id='P-ASOF'",
      "DELETE FROM stock_snapshots WHERE tenant_id=? AND store_id='S-ASOF' AND product_id='P-ASOF'",
      "INSERT INTO stock_snapshots(store_id,product_id,on_hand,in_transit,on_order,as_of,tenant_id) VALUES('S-ASOF','P-ASOF',10,0,0,'2026-11-01',?)",
      "INSERT INTO stock_movements(tenant_id,store_id,product_id,occurred_on,kind,on_hand_delta,in_transit_delta,on_order_delta) VALUES(?,'S-ASOF','P-ASOF','2026-11-01','opening',10,0,0)",
    ].map((statement) => database.prepare(statement).bind(tenantId)));
    await new D1Deps(database, tenantId).stock.upsert({ storeId: "S-ASOF", productId: "P-ASOF", onHand: 7, inTransit: 0, onOrder: 0, asOf: "2026-12-24" });
    const row = await database.prepare("SELECT kind,on_hand_delta FROM stock_movements WHERE store_id='S-ASOF' AND product_id='P-ASOF' ORDER BY rowid DESC LIMIT 1").first<{ kind: string; on_hand_delta: number }>();
    expect(row).toEqual({ kind: "adjustment", on_hand_delta: -3 });
    const total = await database.prepare("SELECT SUM(on_hand_delta) AS total FROM stock_movements WHERE store_id='S-ASOF' AND product_id='P-ASOF'").first<{ total: number }>();
    expect(total?.total).toBe(7);
  });
});

describe("stock movement import contract", () => {
  it("records a sale movement and keeps its total equal to the snapshot", async () => {
    await new D1Deps(database, tenantId).imports.applyImportLine({ sourceKey: "ASOF-contract-sale", format: "yayoi-sales", importedAt: "2026-12-24T00:00:00Z", storeId: "S-ASOF", productId: "P-ASOF", date: "2026-12-24", orderedOn: "2026-12-24", kind: "sale", quantity: 3 });
    const movement = await database.prepare("SELECT kind,on_hand_delta FROM stock_movements WHERE store_id='S-ASOF' AND product_id='P-ASOF' ORDER BY rowid DESC LIMIT 1").first<{ kind: string; on_hand_delta: number }>();
    const total = await database.prepare("SELECT SUM(on_hand_delta) AS total FROM stock_movements WHERE store_id='S-ASOF' AND product_id='P-ASOF'").first<{ total: number }>();
    const snapshot = await database.prepare("SELECT on_hand FROM stock_snapshots WHERE store_id='S-ASOF' AND product_id='P-ASOF'").first<{ on_hand: number }>();
    expect(movement).toEqual({ kind: "sale", on_hand_delta: -3 });
    expect(total?.total).toBe(snapshot?.on_hand);
  });

  it("records a purchase movement and keeps its total equal to the snapshot", async () => {
    await new D1Deps(database, tenantId).imports.applyImportLine({ sourceKey: "ASOF-contract-purchase", format: "yayoi-purchase", importedAt: "2026-12-24T00:00:00Z", storeId: "S-ASOF", productId: "P-ASOF", date: "2026-12-24", orderedOn: "2026-12-24", kind: "purchase", quantity: 5 });
    const movement = await database.prepare("SELECT kind,on_hand_delta FROM stock_movements WHERE store_id='S-ASOF' AND product_id='P-ASOF' ORDER BY rowid DESC LIMIT 1").first<{ kind: string; on_hand_delta: number }>();
    const total = await database.prepare("SELECT SUM(on_hand_delta) AS total FROM stock_movements WHERE store_id='S-ASOF' AND product_id='P-ASOF'").first<{ total: number }>();
    const snapshot = await database.prepare("SELECT on_hand FROM stock_snapshots WHERE store_id='S-ASOF' AND product_id='P-ASOF'").first<{ on_hand: number }>();
    expect(movement).toEqual({ kind: "purchase", on_hand_delta: 5 });
    expect(total?.total).toBe(snapshot?.on_hand);
  });
});

describe("asOf acceptance coverage", () => {
  it("calculates product actuals and forecast differences for the 90-day next-three-month window", async () => {
    await database.batch([
      "INSERT INTO stores(id,name,tenant_id,org_unit_id) VALUES('S-ZC1','C1 Store',?, 'OU-ZC1')",
      "INSERT INTO store_departments(store_id,department,tenant_id,org_unit_id) VALUES('S-ZC1','book',?, 'OU-ZC1-book')",
      "INSERT INTO products(id,name,code,jan,department,condition,price,lead_time_days,safety_stock,target_stock,tenant_id) VALUES('P-ZC1','C1 Product','C-C1','J-C1','book','new',100,3,1,10,?)",
    ].map((statement) => database.prepare(statement).bind(tenantId)));
    const deps = new D1Deps(database, tenantId);
    await deps.stock.upsert({ storeId: "S-ZC1", productId: "P-ZC1", onHand: 10, inTransit: 0, onOrder: 0, asOf: "2026-12-19" });
    await deps.sales.upsert({ storeId: "S-ZC1", productId: "P-ZC1", soldOn: "2026-12-10", quantity: 5 });
    await deps.sales.upsert({ storeId: "S-ZC1", productId: "P-ZC1", soldOn: "2026-12-11", quantity: 7 });
    await deps.sales.upsert({ storeId: "S-ZC1", productId: "P-ZC1", soldOn: "2026-12-20", quantity: 3 });

    const dailyDemand = forecastDailyDemand(monthlyDailyRates([
      { soldOn: "2026-12-10", quantity: 5 },
      { soldOn: "2026-12-11", quantity: 7 },
    ], "2026-12-19")).dailyDemand;
    const categoryTerms = (await database.prepare("SELECT category, search_term searchTerm FROM google_trends_category_terms").all<{ category: string; searchTerm: string }>()).results;
    const searchTerm = googleTrendsSearchTermOf({ netTrendTerm: null, category: "book" }, categoryTerms);
    expect(searchTerm).not.toBeNull();
    const trendRows = (await database.prepare("SELECT week_start weekStart, value FROM google_trends_weekly WHERE search_term=?").bind(searchTerm)).all<{ weekStart: string; value: number }>();
    const correction = trendCorrection((await trendRows).results, "2026-12-19", regularDemandDaysByMonth([{ soldOn: "2026-12-10", quantity: 5 }, { soldOn: "2026-12-11", quantity: 7 }], new Set(), "2026-12-19"));
    expect(correction.state).toBe("ok");
    if (correction.state !== "ok") throw new Error("Expected Google Trends correction data");
    expect(correction.factor).not.toBe(1);
    const expected = { forecastSalesQuantity: dailyDemand * correction.factor * 90, actualSalesAfterAsOf: 3, forecastDifference: null };
    const detail = await (await call("/api/products/P-ZC1?asOf=2026-12-19")).json() as Record<string, unknown>;
    const listed = (await (await call("/api/products?asOf=2026-12-19")).json()) as Record<string, unknown>[];
    expect(detail).toMatchObject(expected);
    expect(listed.find((product) => product.id === "P-ZC1")).toMatchObject(expected);
  });

  it("matches the alerts daily demand for detail and list and handles zero forecast", async () => {
    await database.batch([
      "INSERT INTO stores(id,name,tenant_id,org_unit_id) VALUES('S-RATIO','Ratio Store',?, 'OU-RATIO')",
      "INSERT INTO store_departments(store_id,department,tenant_id,org_unit_id) VALUES('S-RATIO','book',?, 'OU-RATIO-book')",
      "INSERT INTO products(id,name,code,jan,department,condition,price,lead_time_days,safety_stock,target_stock,tenant_id) VALUES('P-RATIO','Ratio Product','C-RATIO','J-RATIO','book','new',100,2,1,10,?)",
      "INSERT INTO products(id,name,code,jan,department,condition,price,lead_time_days,safety_stock,target_stock,tenant_id) VALUES('P-ZERO','Zero Forecast Product','C-ZERO','J-ZERO','book','new',100,2,1,10,?)",
      "INSERT INTO products(id,name,code,jan,department,condition,price,lead_time_days,safety_stock,target_stock,tenant_id) VALUES('P-NO-SALES','No Sales Product','C-NO-SALES','J-NO-SALES','book','new',100,2,1,10,?)",
      "INSERT INTO stock_snapshots(store_id,product_id,on_hand,in_transit,on_order,as_of,tenant_id) VALUES('S-RATIO','P-RATIO',10,0,0,'2026-12-01',?)",
      "INSERT INTO stock_snapshots(store_id,product_id,on_hand,in_transit,on_order,as_of,tenant_id) VALUES('S-RATIO','P-ZERO',10,0,0,'2026-12-01',?)",
      "INSERT INTO stock_snapshots(store_id,product_id,on_hand,in_transit,on_order,as_of,tenant_id) VALUES('S-RATIO','P-NO-SALES',10,0,0,'2026-12-01',?)",
    ].map((statement) => database.prepare(statement).bind(tenantId)));
    const deps = new D1Deps(database, tenantId);
    await deps.sales.upsert({ storeId: "S-RATIO", productId: "P-RATIO", soldOn: "2026-01-01", quantity: 365 });
    await deps.sales.upsert({ storeId: "S-RATIO", productId: "P-RATIO", soldOn: "2026-12-02", quantity: 3 });
    await deps.sales.upsert({ storeId: "S-RATIO", productId: "P-RATIO", soldOn: "2026-12-26", quantity: 3 });
    await deps.sales.upsert({ storeId: "S-RATIO", productId: "P-RATIO", soldOn: "2027-03-25", quantity: 4 });
    await deps.sales.upsert({ storeId: "S-RATIO", productId: "P-ZERO", soldOn: "2026-12-02", quantity: 3 });

    const asOf = "2026-12-25";
    const dailyDemand = forecastDailyDemand(monthlyDailyRates([
      { soldOn: "2026-01-01", quantity: 365 },
      { soldOn: "2026-12-02", quantity: 3 },
    ], asOf)).dailyDemand;
    const zeroDailyDemand = forecastDailyDemand(monthlyDailyRates([{ soldOn: "2026-12-02", quantity: 3 }], asOf)).dailyDemand;
    const categoryTerms = (await database.prepare("SELECT category, search_term searchTerm FROM google_trends_category_terms").all<{ category: string; searchTerm: string }>()).results;
    const searchTerm = googleTrendsSearchTermOf({ netTrendTerm: null, category: "book" }, categoryTerms);
    expect(searchTerm).not.toBeNull();
    const trendRows = (await database.prepare("SELECT week_start weekStart, value FROM google_trends_weekly WHERE search_term=?").bind(searchTerm)).all<{ weekStart: string; value: number }>();
    const correction = trendCorrection((await trendRows).results, asOf, regularDemandDaysByMonth([{ soldOn: "2026-01-01", quantity: 365 }, { soldOn: "2026-12-02", quantity: 3 }], new Set(), asOf));
    const zeroCorrection = trendCorrection((await trendRows).results, asOf, regularDemandDaysByMonth([{ soldOn: "2026-12-02", quantity: 3 }], new Set(), asOf));
    if (zeroCorrection.state !== "ok") throw new Error("Expected zero product correction data");
    expect(correction.state).toBe("ok");
    if (correction.state !== "ok") throw new Error("Expected Google Trends correction data");
    expect(correction.factor).not.toBe(1);
    const detail = await (await call(`/api/products/P-RATIO?asOf=${asOf}`)).json() as Record<string, unknown>;
    const zeroDetail = await (await call(`/api/products/P-ZERO?asOf=${asOf}`)).json() as Record<string, unknown>;
    const noSalesDetail = await (await call(`/api/products/P-NO-SALES?asOf=${asOf}`)).json() as Record<string, unknown>;
    const listed = await (await call(`/api/products?asOf=${asOf}`)).json() as Record<string, unknown>[];
    expect(detail).toMatchObject({ forecastSalesQuantity: dailyDemand * correction.factor * 90, actualSalesAfterAsOf: 7, forecastDifference: (7 - dailyDemand * correction.factor * 90) / (dailyDemand * correction.factor * 90) });
    expect(zeroDetail).toMatchObject({ forecastSalesQuantity: zeroDailyDemand * zeroCorrection.factor * 90, actualSalesAfterAsOf: 0, forecastDifference: -1 });
    expect(noSalesDetail).toMatchObject({ forecastSalesQuantity: 0, actualSalesAfterAsOf: 0, forecastDifference: null });
    expect(listed.find((product) => product.id === "P-RATIO")).toMatchObject({ forecastSalesQuantity: dailyDemand * correction.factor * 90, actualSalesAfterAsOf: 7, forecastDifference: (7 - dailyDemand * correction.factor * 90) / (dailyDemand * correction.factor * 90) });
    expect(listed.find((product) => product.id === "P-ZERO")).toMatchObject({ forecastSalesQuantity: zeroDailyDemand * zeroCorrection.factor * 90, actualSalesAfterAsOf: 0, forecastDifference: -1 });
    expect(listed.find((product) => product.id === "P-NO-SALES")).toMatchObject({ forecastSalesQuantity: 0, actualSalesAfterAsOf: 0, forecastDifference: null });
  });

  it("keeps asOf product, store, alert and overview reads inside a single-store scope", async () => {
    await database.batch([
      "INSERT INTO org_units(id,tenant_id,parent_id,name,kind) VALUES('OU-ZC2-A',?,'OU-T-SAMPLE','C2 A','店舗')",
      "INSERT INTO org_units(id,tenant_id,parent_id,name,kind) VALUES('OU-ZC2-B',?,'OU-T-SAMPLE','C2 B','店舗')",
      "INSERT INTO stores(id,name,tenant_id,org_unit_id) VALUES('S-ZC2-A','C2 A',?, 'OU-ZC2-A')",
      "INSERT INTO stores(id,name,tenant_id,org_unit_id) VALUES('S-ZC2-B','C2 B',?, 'OU-ZC2-B')",
      "INSERT INTO store_departments(store_id,department,tenant_id,org_unit_id) VALUES('S-ZC2-A','book',?, 'OU-ZC2-A-book')",
      "INSERT INTO store_departments(store_id,department,tenant_id,org_unit_id) VALUES('S-ZC2-B','book',?, 'OU-ZC2-B-book')",
      "INSERT INTO products(id,name,code,jan,department,condition,price,lead_time_days,safety_stock,target_stock,tenant_id) VALUES('P-ZC2','C2 Product','C-C2','J-C2','book','new',100,1,1,10,?)",
    ].map((statement) => database.prepare(statement).bind(tenantId)));
    const deps = new D1Deps(database, tenantId);
    await deps.stock.upsert({ storeId: "S-ZC2-A", productId: "P-ZC2", onHand: 4, inTransit: 0, onOrder: 0, asOf: "2026-12-19" });
    await deps.stock.upsert({ storeId: "S-ZC2-B", productId: "P-ZC2", onHand: 9, inTransit: 0, onOrder: 0, asOf: "2026-12-19" });
    await deps.sales.upsert({ storeId: "S-ZC2-A", productId: "P-ZC2", soldOn: "2026-12-20", quantity: 2 });
    await deps.sales.upsert({ storeId: "S-ZC2-B", productId: "P-ZC2", soldOn: "2026-12-20", quantity: 9 });
    await database.prepare("INSERT INTO alerts(id,kind,product_id,store_id,status,created_at,tenant_id) VALUES('A-ZC2-B','shortage-risk','P-ZC2','S-ZC2-B','未対応','2026-12-20',?)").bind(tenantId).run();
    const access: AccessContext = {
      user: { id: "U-C2", displayName: "C2 scoped user", roleId: "scoped-admin", roleName: "Scoped admin" },
      permissions: [], tenantId,
      visibleNodeIds: new Set(["OU-ZC2-A"]),
      placement: { storeNodeIds: new Map([["S-ZC2-A", "OU-ZC2-A"], ["S-ZC2-B", "OU-ZC2-B"]]), departmentNodeIds: new Map() },
    };
    const scoped = scopeDeps(createDeps(workerEnv), access);
    const [currentProduct, datedProduct, currentStores, datedStores, currentAlerts, datedAlerts, currentOverview, datedOverview] = await Promise.all([
      handleApi(request("/api/products/P-ZC2"), scoped, undefined, undefined, undefined, true), handleApi(request("/api/products/P-ZC2?asOf=2026-12-19"), scoped, undefined, undefined, undefined, true),
      handleApi(request("/api/stores"), scoped, undefined, undefined, undefined, true), handleApi(request("/api/stores?asOf=2026-12-19"), scoped, undefined, undefined, undefined, true),
      handleApi(request("/api/alerts"), scoped, undefined, undefined, undefined, true), handleApi(request("/api/alerts?asOf=2026-12-19"), scoped, undefined, undefined, undefined, true),
      handleApi(request("/api/overview"), scoped, undefined, undefined, undefined, true), handleApi(request("/api/overview?asOf=2026-12-19"), scoped, undefined, undefined, undefined, true),
    ]);
    const product = await datedProduct.json() as { stock: number; stockByStore?: { storeId: string }[]; actualSalesAfterAsOf: number };
    expect((await currentProduct.json() as { stock: number }).stock).toBe(4);
    expect(product).toMatchObject({ stock: 4, actualSalesAfterAsOf: 2 });
    expect(product.stockByStore?.map((row) => row.storeId)).toEqual(["S-ZC2-A"]);
    expect((await currentStores.json() as { id: string }[]).map((store) => store.id)).toEqual(["S-ZC2-A"]);
    expect((await datedStores.json() as { id: string }[]).map((store) => store.id)).toEqual(["S-ZC2-A"]);
    for (const response of [await currentAlerts.json(), await datedAlerts.json()] as { storeId: string }[][])
      expect(response.every((alert) => alert.storeId === "S-ZC2-A")).toBe(true);
    for (const response of [await currentOverview.json(), await datedOverview.json()] as { nodes?: { id: string }[] }[])
      expect(response.nodes?.every((node) => !node.id.includes("C2-B"))).toBe(true);
  });

  it("returns each repeated absolute stock value at its effective date and balances movements", async () => {
    const deps = new D1Deps(database, tenantId);
    await database.prepare("INSERT INTO stock_snapshots(store_id,product_id,on_hand,in_transit,on_order,as_of,tenant_id) VALUES('S-ZC3','P-ZC3',10,0,0,'2026-11-01',?)").bind(tenantId).run();
    await database.prepare("INSERT INTO stock_movements(tenant_id,store_id,product_id,occurred_on,kind,on_hand_delta,in_transit_delta,on_order_delta) VALUES(?,'S-ZC3','P-ZC3','2026-11-01','opening',10,0,0)").bind(tenantId).run();
    await deps.stock.upsert({ storeId: "S-ZC3", productId: "P-ZC3", onHand: 5, inTransit: 0, onOrder: 0, asOf: "2026-11-15" });
    await deps.stock.upsert({ storeId: "S-ZC3", productId: "P-ZC3", onHand: 8, inTransit: 0, onOrder: 0, asOf: "2026-12-01" });
    const movements = await deps.stockMovements.list("S-ZC3", "P-ZC3");
    for (const [asOf, expected] of [["2026-11-14", 10], ["2026-11-15", 5], ["2026-11-30", 5], ["2026-12-01", 8]] as const)
      expect(stockAsOf(movements, asOf)[0]?.onHand).toBe(expected);
    expect(movements.reduce((sum, movement) => sum + movement.onHandDelta, 0)).toBe(8);
  });

  it("accepts asOf on dashboard and net-trend reads while rejecting malformed dates", async () => {
    await database.batch([
      "INSERT INTO stores(id,name,tenant_id,org_unit_id) VALUES('S-ZC4','C4 Store',?, 'OU-ZC4')",
      "INSERT INTO store_departments(store_id,department,tenant_id,org_unit_id) VALUES('S-ZC4','book',?, 'OU-ZC4-book')",
      "INSERT INTO products(id,name,code,jan,department,condition,price,lead_time_days,safety_stock,target_stock,tenant_id) VALUES('P-ZC4','C4 Product','C-C4','J-C4','book','new',100,1,0,10,?)",
    ].map((statement) => database.prepare(statement).bind(tenantId)));
    const datedDeps = new D1Deps(database, tenantId);
    await datedDeps.stock.upsert({ storeId: "S-ZC4", productId: "P-ZC4", onHand: 1, inTransit: 0, onOrder: 0, asOf: "2026-12-19" });
    await datedDeps.sales.upsert({ storeId: "S-ZC4", productId: "P-ZC4", soldOn: "2026-12-20", quantity: 10 });
    const dashboard = await call("/api/dashboard?asOf=2026-12-19");
    const trend = await call("/api/products/P-ASOF/net-trend?asOf=2026-12-19");
    expect(dashboard.status).toBe(200);
    expect((await dashboard.clone().json() as { toPurchase: { productId: string }[] }).toPurchase.some((row) => row.productId === "P-ZC4")).toBe(false);
    expect(trend.status).toBe(200);
    const invalidDashboard = await call("/api/dashboard?asOf=2026-02-30");
    const invalidTrend = await call("/api/products/P-ASOF/net-trend?asOf=2026/12/19");
    expect(invalidDashboard.status).toBe(400);
    expect(invalidTrend.status).toBe(400);
    const current = await call("/api/dashboard");
    expect(current.status).toBe(200);
    expect(Object.keys(await current.json())).toEqual(["summary", "toPurchase", "stagnant"]);
  });

  it("keeps a below-reorder product in overview nodes at its asOf date", async () => {
    await database.batch([
      "INSERT INTO org_units(id,tenant_id,parent_id,name,kind) VALUES('OU-ZC5','T-SAMPLE','OU-T-SAMPLE','C5 Store','店舗')",
      "INSERT INTO stores(id,name,tenant_id,org_unit_id) VALUES('S-ZC5','C5 Store',?, 'OU-ZC5')",
      "INSERT INTO store_departments(store_id,department,tenant_id,org_unit_id) VALUES('S-ZC5','book',?, 'OU-ZC5-book')",
      "INSERT INTO products(id,name,code,jan,department,condition,price,lead_time_days,safety_stock,target_stock,tenant_id) VALUES('P-ZC5','C5 Product','C-C5','J-C5','book','new',100,2,5,10,?)",
    ].map((statement) => database.prepare(statement).bind(...(statement.includes("?") ? [tenantId] : []))));
    const deps = new D1Deps(database, tenantId);
    await deps.stock.upsert({ storeId: "S-ZC5", productId: "P-ZC5", onHand: 1, inTransit: 0, onOrder: 0, asOf: "2026-12-19" });
    const response = await call("/api/overview?asOf=2026-12-19");
    expect(response.status).toBe(200);
    const overview = await response.json() as { nodes: { id: string }[] };
    expect(overview.nodes.some((node) => node.id === "OU-ZC5")).toBe(true);
  });

  it("uses the tenant ingested last sale date for stopped-product forecast differences", async () => {
    await database.batch([
      "DELETE FROM alerts",
      "DELETE FROM sales_daily_weekday",
      "DELETE FROM sales_daily",
      "DELETE FROM stock_snapshots",
      "DELETE FROM store_departments",
      "DELETE FROM stores",
      "DELETE FROM products",
      "INSERT INTO stores(id,name,tenant_id,org_unit_id) VALUES('S-INGESTED','Ingested Store',?, 'OU-INGESTED')",
      "INSERT INTO store_departments(store_id,department,tenant_id,org_unit_id) VALUES('S-INGESTED','book',?, 'OU-INGESTED-book')",
      "INSERT INTO products(id,name,code,jan,department,condition,price,lead_time_days,safety_stock,target_stock,tenant_id) VALUES('P-STOP','Stopped Product','C-STOP','J-STOP','book','new',100,2,1,10,?)",
      "INSERT INTO products(id,name,code,jan,department,condition,price,lead_time_days,safety_stock,target_stock,tenant_id) VALUES('P-LIVE','Live Product','C-LIVE','J-LIVE','book','new',100,2,1,10,?)",
    ].map((statement) => database.prepare(statement).bind(...(statement.includes("?") ? [tenantId] : []))));
    const sales = new D1Deps(database, tenantId).sales;
    await sales.upsert({ storeId: "S-INGESTED", productId: "P-STOP", soldOn: "2025-05-15", quantity: 4 });
    await sales.upsert({ storeId: "S-INGESTED", productId: "P-LIVE", soldOn: "2025-05-15", quantity: 4 });
    await sales.upsert({ storeId: "S-INGESTED", productId: "P-LIVE", soldOn: "2025-12-15", quantity: 6 });

    const stopped = await (await call("/api/products/P-STOP?asOf=2025-06-30")).json() as Record<string, unknown>;
    const products = await (await call("/api/products?asOf=2025-06-30")).json() as Record<string, unknown>[];
    expect(stopped).toMatchObject({ actualSalesAfterAsOf: 0, forecastDifference: -1 });
    expect(products.find((product) => product.id === "P-STOP")).toMatchObject({ actualSalesAfterAsOf: 0, forecastDifference: -1 });
    expect(products.find((product) => product.id === "P-LIVE")?.forecastDifference).toEqual(expect.any(Number));
  });

  it("returns null for every product when the forecast window extends past tenant ingestion", async () => {
    await database.batch([
      "DELETE FROM alerts",
      "DELETE FROM sales_daily_weekday",
      "DELETE FROM sales_daily",
      "DELETE FROM sales_product_year_summary",
      "DELETE FROM sales_product_year",
      "DELETE FROM stock_snapshots",
      "DELETE FROM store_departments",
      "DELETE FROM stores",
      "DELETE FROM products",
      "INSERT INTO stores(id,name,tenant_id,org_unit_id) VALUES('S-LATEST','Latest Sale Store',?, 'OU-LATEST')",
      "INSERT INTO store_departments(store_id,department,tenant_id,org_unit_id) VALUES('S-LATEST','book',?, 'OU-LATEST-book')",
      "INSERT INTO products(id,name,code,jan,department,condition,price,lead_time_days,safety_stock,target_stock,tenant_id) VALUES('P-EARLY','Early Product','C-EARLY','J-EARLY','book','new',100,2,1,10,?)",
      "INSERT INTO products(id,name,code,jan,department,condition,price,lead_time_days,safety_stock,target_stock,tenant_id) VALUES('P-LATEST','Latest Product','C-LATEST','J-LATEST','book','new',100,2,1,10,?)",
    ].map((statement) => database.prepare(statement).bind(...(statement.includes("?") ? [tenantId] : []))));
    const sales = new D1Deps(database, tenantId).sales;
    await sales.upsert({ storeId: "S-LATEST", productId: "P-EARLY", soldOn: "2025-11-15", quantity: 4 });
    await sales.upsert({ storeId: "S-LATEST", productId: "P-LATEST", soldOn: "2025-11-15", quantity: 4 });
    await sales.upsert({ storeId: "S-LATEST", productId: "P-LATEST", soldOn: "2025-12-15", quantity: 6 });

    const products = await (await call("/api/products?asOf=2025-11-30")).json() as Record<string, unknown>[];
    expect(products).toHaveLength(2);
    expect(products.every((product) => product.forecastDifference === null)).toBe(true);
  });
});
