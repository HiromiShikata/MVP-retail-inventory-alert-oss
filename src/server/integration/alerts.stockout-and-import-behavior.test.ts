import { env } from "cloudflare:test";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { handleApi } from "../adapter/http/router";
import { createDeps } from "../composition";

type MigrationMap = Record<string, string>;
declare global { interface ImportMeta { glob: (pattern: string, options: { query: string; import: "default"; eager: true }) => MigrationMap; } }

const migrations = import.meta.glob("../../../migrations/*.sql", { query: "?raw", import: "default", eager: true });
const database = env.DB;
const request = (path: string, init?: RequestInit) => new Request(`https://test.local${path}`, init);
const applyMigration = async (sql: string) => {
  const statements = sql.split(";").map(value => value.trim()).filter(Boolean);
  for (let index = 0; index < statements.length; index += 50)
    await database.batch(statements.slice(index, index + 50).map(statement => database.prepare(statement)));
};

const applyMigrations = async () => {
  for (const sql of Object.entries(migrations).sort(([left], [right]) => left.localeCompare(right)).map(([, value]) => value)) {
    const statements = sql.split(";").map(value => value.trim()).filter(Boolean);
    for (let index = 0; index < statements.length; index += 50)
      await database.batch(statements.slice(index, index + 50).map(statement => database.prepare(statement)));
  }
  await database.batch([
    database.prepare("CREATE TABLE IF NOT EXISTS stock_daily(tenant_id TEXT NOT NULL,store_id TEXT NOT NULL,product_id TEXT NOT NULL,stock_date TEXT NOT NULL,on_hand INTEGER NOT NULL,PRIMARY KEY(tenant_id,store_id,product_id,stock_date))"),
    database.prepare("CREATE TABLE IF NOT EXISTS stock_counts(tenant_id TEXT NOT NULL,store_id TEXT NOT NULL,product_id TEXT NOT NULL,counted_on TEXT NOT NULL,book_quantity INTEGER NOT NULL,counted_quantity INTEGER NOT NULL,difference INTEGER NOT NULL,recorded_at TEXT NOT NULL,PRIMARY KEY(tenant_id,store_id,product_id,counted_on))"),
  ]);
};

const seed = async (tenantId: string, storeIds: string[], productIds: string[]) => {
  await database.batch([
    database.prepare("DELETE FROM stock_counts WHERE tenant_id=?").bind(tenantId),
    database.prepare("DELETE FROM stock_daily WHERE tenant_id=?").bind(tenantId),
    database.prepare("DELETE FROM stock_snapshots WHERE tenant_id=?").bind(tenantId),
    database.prepare("DELETE FROM sales_daily_weekday WHERE tenant_id=?").bind(tenantId),
    database.prepare("DELETE FROM sales_daily WHERE tenant_id=?").bind(tenantId),
    database.prepare("DELETE FROM sales_product_year WHERE tenant_id=?").bind(tenantId),
    database.prepare("DELETE FROM products WHERE tenant_id=?").bind(tenantId),
    database.prepare("DELETE FROM stores WHERE tenant_id=?").bind(tenantId),
    database.prepare("DELETE FROM tenants WHERE id=?").bind(tenantId),
  ]);
  await database.prepare("INSERT INTO tenants(id,name,created_at) VALUES(?,?,?)").bind(tenantId, tenantId, "2026-12-25").run();
  for (const storeId of storeIds) {
    await database.prepare("INSERT INTO stores(id,name,tenant_id) VALUES(?,?,?)").bind(storeId, storeId, tenantId).run();
  }
  for (const [index, productId] of productIds.entries()) {
    await database.prepare("INSERT INTO products(id,name,code,jan,department,condition,price,lead_time_days,safety_stock,target_stock,tenant_id) VALUES(?,?,?,?,?,?,?,?,?,?,?)").bind(productId, productId, `C-${productId}`, `4900000000${String(index + 1).padStart(3, "0")}`, "book", "new", 100, 7, 2, 10, tenantId).run();
  }
};

const seedSales = async (tenantId: string, storeId: string, productId: string, sales: [string, number][]) => {
  await database.batch(sales.flatMap(([soldOn, quantity]) => [
    database.prepare("INSERT INTO sales_daily(store_id,product_id,sold_on,quantity,tenant_id) VALUES(?,?,?,?,?)").bind(storeId, productId, soldOn, quantity, tenantId),
    database.prepare("INSERT INTO sales_daily_weekday(store_id,product_id,sold_on,quantity,tenant_id) VALUES(?,?,?,?,?)").bind(storeId, productId, soldOn, quantity, tenantId),
  ]));
  await database.prepare("INSERT INTO sales_product_year SELECT product_id,substr(sold_on,1,4),tenant_id,SUM(quantity),json_group_array(json_object('storeId',store_id,'productId',product_id,'soldOn',sold_on,'quantity',quantity) ORDER BY rowid) FROM sales_daily_weekday WHERE tenant_id=? AND product_id=? GROUP BY product_id,substr(sold_on,1,4),tenant_id").bind(tenantId, productId).run();
};

const recomputeAlertsThroughStockImport = async (tenantId: string, storeId: string) => {
  const response = await handleApi(request("/api/imports", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind: "stock", csv: `JAN,店舗,日付,在庫数\n4900000000001,${storeId},2026/12/25,1`, mapping: { jan: "JAN", store: "店舗", date: "日付", onHand: "在庫数" } }) }), createDeps({ DB: database, ASSETS: { fetch: async () => new Response() } }, tenantId));
  expect(response.status).toBe(200);
};

const getAlerts = async (tenantId: string) => {
  const response = await handleApi(request("/api/alerts"), createDeps({ DB: database, ASSETS: { fetch: async () => new Response() } }, tenantId));
  expect(response.status).toBe(200);
  return await response.json() as { kind: string; storeId: string; productId: string; reorderBreakdown?: { effectiveStock: number; onHand: number; inTransit: number; onOrder: number; leadTimeSource: string; orderQuantity: number; dailyDemand: number; reorderPoint?: number; targetStock?: number }; stockCounts?: { countedOn: string }[] }[];
};

describe("D1 alert stockout and import behavior", () => {
  beforeAll(applyMigrations);

  const mappedStockImport = (tenantId: string, csv: string) => handleApi(request("/api/imports", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind: "stock", csv, mapping: { jan: "JAN", store: "店舗", date: "日付", onHand: "在庫数" } }) }), createDeps({ DB: database, ASSETS: { fetch: async () => new Response() } }, tenantId));

  it("keeps the first multi-day stock import's daily history, snapshot, and movements", async () => {
    const tenantId = "T-SECOND-STOCK-CHARACTERIZATION";
    const storeId = "S-SECOND-STOCK-CHARACTERIZATION";
    const productId = "P-SECOND-STOCK-CHARACTERIZATION";
    await seed(tenantId, [storeId], [productId]);
    const csv = `JAN,店舗,日付,在庫数\n4900000000001,${storeId},2026/12/20,10\n4900000000001,${storeId},2026/12/21,8\n4900000000001,${storeId},2026/12/22,6`;
    const response = await mappedStockImport(tenantId, csv);
    expect(await response.json()).toEqual({ inserted: 3, duplicates: 0, rejected: [] });
    expect((await database.prepare("SELECT stock_date,on_hand FROM stock_daily WHERE tenant_id=? ORDER BY stock_date").bind(tenantId).all()).results).toEqual([
      { stock_date: "2026-12-20", on_hand: 10 },
      { stock_date: "2026-12-21", on_hand: 8 },
      { stock_date: "2026-12-22", on_hand: 6 },
    ]);
    expect(await database.prepare("SELECT on_hand,as_of FROM stock_snapshots WHERE tenant_id=? AND store_id=? AND product_id=?").bind(tenantId, storeId, productId).first()).toEqual({ on_hand: 6, as_of: "2026-12-22" });
    expect((await database.prepare("SELECT COUNT(*) AS count FROM stock_movements WHERE tenant_id=? AND store_id=? AND product_id=?").bind(tenantId, storeId, productId).first<{ count: number }>())?.count).toBe(3);
  });

  it("reports zero duplicates on the first column-mapped stock import", async () => {
    const tenantId = "T-SECOND-STOCK-FIRST-DUPLICATES";
    const storeId = "S-SECOND-STOCK-FIRST-DUPLICATES";
    await seed(tenantId, [storeId], ["P-SECOND-STOCK-FIRST-DUPLICATES"]);
    const response = await mappedStockImport(tenantId, `JAN,店舗,日付,在庫数\n4900000000001,${storeId},2026/12/20,4`);
    expect(await response.json()).toEqual({ inserted: 1, duplicates: 0, rejected: [] });
  });

  it("counts every identical multi-day stock re-import row as a duplicate without changing stock state", async () => {
    const tenantId = "T-SECOND-STOCK-MULTI-DUPLICATES";
    const storeId = "S-SECOND-STOCK-MULTI-DUPLICATES";
    const productId = "P-SECOND-STOCK-MULTI-DUPLICATES";
    await seed(tenantId, [storeId], [productId]);
    const csv = `JAN,店舗,日付,在庫数\n4900000000001,${storeId},2026/12/20,10\n4900000000001,${storeId},2026/12/21,8\n4900000000001,${storeId},2026/12/22,6`;
    await mappedStockImport(tenantId, csv);
    const beforeDaily = (await database.prepare("SELECT stock_date,on_hand FROM stock_daily WHERE tenant_id=? ORDER BY stock_date").bind(tenantId).all()).results;
    const beforeSnapshot = await database.prepare("SELECT on_hand,as_of FROM stock_snapshots WHERE tenant_id=? AND store_id=? AND product_id=?").bind(tenantId, storeId, productId).first();
    const beforeMovements = (await database.prepare("SELECT COUNT(*) AS count FROM stock_movements WHERE tenant_id=? AND store_id=? AND product_id=?").bind(tenantId, storeId, productId).first<{ count: number }>())?.count;
    const response = await mappedStockImport(tenantId, csv);
    expect(await response.json()).toEqual({ inserted: 0, duplicates: 3, rejected: [] });
    expect((await database.prepare("SELECT stock_date,on_hand FROM stock_daily WHERE tenant_id=? ORDER BY stock_date").bind(tenantId).all()).results).toEqual(beforeDaily);
    expect(await database.prepare("SELECT on_hand,as_of FROM stock_snapshots WHERE tenant_id=? AND store_id=? AND product_id=?").bind(tenantId, storeId, productId).first()).toEqual(beforeSnapshot);
    expect((await database.prepare("SELECT COUNT(*) AS count FROM stock_movements WHERE tenant_id=? AND store_id=? AND product_id=?").bind(tenantId, storeId, productId).first<{ count: number }>())?.count).toBe(beforeMovements);
  });

  it("counts an identical single-row stock re-import as one duplicate without a movement", async () => {
    const tenantId = "T-SECOND-STOCK-SINGLE-DUPLICATE";
    const storeId = "S-SECOND-STOCK-SINGLE-DUPLICATE";
    const productId = "P-SECOND-STOCK-SINGLE-DUPLICATE";
    await seed(tenantId, [storeId], [productId]);
    const csv = `JAN,店舗,日付,在庫数\n4900000000001,${storeId},2026/12/20,4`;
    await mappedStockImport(tenantId, csv);
    const beforeMovements = (await database.prepare("SELECT COUNT(*) AS count FROM stock_movements WHERE tenant_id=? AND store_id=? AND product_id=?").bind(tenantId, storeId, productId).first<{ count: number }>())?.count;
    const response = await mappedStockImport(tenantId, csv);
    expect(await response.json()).toEqual({ inserted: 0, duplicates: 1, rejected: [] });
    expect((await database.prepare("SELECT COUNT(*) AS count FROM stock_movements WHERE tenant_id=? AND store_id=? AND product_id=?").bind(tenantId, storeId, productId).first<{ count: number }>())?.count).toBe(beforeMovements);
  });

  it("backfills pre-deploy stock before a router re-import and reports both rows as duplicates", async () => {
    const tenantId = "T-STOCK-REIMPORT-BACKFILL-ACCEPTANCE";
    const storeId = "S-STOCK-REIMPORT-BACKFILL-ACCEPTANCE";
    const productId = "P-STOCK-REIMPORT-BACKFILL-ACCEPTANCE";
    await seed(tenantId, [storeId], [productId]);
    await database.batch([
      database.prepare("DELETE FROM stock_import_lines WHERE tenant_id=?").bind(tenantId),
      database.prepare("INSERT INTO stock_daily(tenant_id,store_id,product_id,stock_date,on_hand) VALUES(?,?,?,?,?)").bind(tenantId, storeId, productId, "2026-12-20", 10),
      database.prepare("INSERT INTO stock_daily(tenant_id,store_id,product_id,stock_date,on_hand) VALUES(?,?,?,?,?)").bind(tenantId, storeId, productId, "2026-12-21", 8),
      database.prepare("INSERT INTO stock_snapshots(store_id,product_id,on_hand,in_transit,on_order,as_of,tenant_id) VALUES(?,?,?,?,?,?,?)").bind(storeId, productId, 8, 0, 0, "2026-12-21", tenantId),
    ]);
    await applyMigration(migrations["../../../migrations/0023_stock_import_lines.sql"]!);

    const csv = `JAN,店舗,日付,在庫数,入荷予定,発注残\n4900000000001,${storeId},2026/12/20,10,0,0\n4900000000001,${storeId},2026/12/21,8,0,0`;
    const beforeMovements = (await database.prepare("SELECT COUNT(*) AS count FROM stock_movements WHERE tenant_id=? AND store_id=? AND product_id=?").bind(tenantId, storeId, productId).first<{ count: number }>())?.count;
    const response = await handleApi(request("/api/imports", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind: "stock", csv, mapping: { jan: "JAN", store: "店舗", date: "日付", onHand: "在庫数", inTransit: "入荷予定", onOrder: "発注残" } }) }), createDeps({ DB: database, ASSETS: { fetch: async () => new Response() } }, tenantId));

    expect(await response.json()).toEqual({ inserted: 0, duplicates: 2, rejected: [] });
    expect((await database.prepare("SELECT COUNT(*) AS count FROM stock_movements WHERE tenant_id=? AND store_id=? AND product_id=?").bind(tenantId, storeId, productId).first<{ count: number }>())?.count).toBe(beforeMovements);
  });

  it("rejects the same unknown JAN with the same line and reason instead of counting a duplicate", async () => {
    const tenantId = "T-SECOND-STOCK-REJECTED-REIMPORT";
    const storeId = "S-SECOND-STOCK-REJECTED-REIMPORT";
    await seed(tenantId, [storeId], ["P-SECOND-STOCK-REJECTED-REIMPORT"]);
    const csv = `JAN,店舗,日付,在庫数\n4900000000999,${storeId},2026/12/20,4`;
    const first = await mappedStockImport(tenantId, csv);
    const second = await mappedStockImport(tenantId, csv);
    expect(await first.json()).toEqual({ inserted: 0, duplicates: 0, rejected: [{ line: 2, reason: "数量が数値ではありません" }] });
    expect(await second.json()).toEqual({ inserted: 0, duplicates: 0, rejected: [{ line: 2, reason: "数量が数値ではありません" }] });
  });

  it("restores the latest stock snapshot after a sales import", async () => {
    const tenantId = "T-SECOND-STOCK-RESTORE-CHARACTERIZATION";
    const storeId = "S-SECOND-STOCK-RESTORE-CHARACTERIZATION";
    const productId = "P-SECOND-STOCK-RESTORE-CHARACTERIZATION";
    await seed(tenantId, [storeId], [productId]);
    await database.prepare("UPDATE stores SET code=? WHERE id=? AND tenant_id=?").bind(storeId, storeId, tenantId).run();
    const stockCsv = `JAN,店舗,日付,在庫数\n4900000000001,${storeId},2026/12/20,10\n4900000000001,${storeId},2026/12/21,8\n4900000000001,${storeId},2026/12/22,6`;
    await mappedStockImport(tenantId, stockCsv);
    const salesCsv = `取引明細ID,取引日時,店舗コード,商品コード,商品名,部門名,数量,販売単価,値引き後計\nTX-SECOND-STOCK-RESTORE,2026/12/22 09:00:00,${storeId},4900000000001,Test,book,2,100,200`;
    const salesResponse = await handleApi(request("/api/imports", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind: "sales", csv: salesCsv }) }), createDeps({ DB: database, ASSETS: { fetch: async () => new Response() } }, tenantId));
    expect(salesResponse.status).toBe(200);
    expect((await database.prepare("SELECT on_hand FROM stock_snapshots WHERE tenant_id=? AND store_id=? AND product_id=?").bind(tenantId, storeId, productId).first<{ on_hand: number }>())?.on_hand).toBe(4);
    await mappedStockImport(tenantId, stockCsv);
    expect((await database.prepare("SELECT on_hand FROM stock_snapshots WHERE tenant_id=? AND store_id=? AND product_id=?").bind(tenantId, storeId, productId).first<{ on_hand: number }>())?.on_hand).toBe(6);
  });

  it("reports only the restored stock row as inserted after a sales import", async () => {
    const tenantId = "T-SECOND-STOCK-RESTORE-DUPLICATES";
    const storeId = "S-SECOND-STOCK-RESTORE-DUPLICATES";
    const productId = "P-SECOND-STOCK-RESTORE-DUPLICATES";
    await seed(tenantId, [storeId], [productId]);
    await database.prepare("UPDATE stores SET code=? WHERE id=? AND tenant_id=?").bind(storeId, storeId, tenantId).run();
    const stockCsv = `JAN,店舗,日付,在庫数\n4900000000001,${storeId},2026/12/20,10\n4900000000001,${storeId},2026/12/21,8\n4900000000001,${storeId},2026/12/22,6`;
    await mappedStockImport(tenantId, stockCsv);
    const salesCsv = `取引明細ID,取引日時,店舗コード,商品コード,商品名,部門名,数量,販売単価,値引き後計\nTX-SECOND-STOCK-RESTORE-DUPLICATES,2026/12/22 09:00:00,${storeId},4900000000001,Test,book,2,100,200`;
    await handleApi(request("/api/imports", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind: "sales", csv: salesCsv }) }), createDeps({ DB: database, ASSETS: { fetch: async () => new Response() } }, tenantId));
    const beforeMovements = (await database.prepare("SELECT COUNT(*) AS count FROM stock_movements WHERE tenant_id=? AND store_id=? AND product_id=?").bind(tenantId, storeId, productId).first<{ count: number }>())?.count;
    const response = await mappedStockImport(tenantId, stockCsv);
    expect(await response.json()).toEqual({ inserted: 1, duplicates: 2, rejected: [] });
    expect((await database.prepare("SELECT COUNT(*) AS count FROM stock_movements WHERE tenant_id=? AND store_id=? AND product_id=?").bind(tenantId, storeId, productId).first<{ count: number }>())?.count).toBe((beforeMovements ?? 0) + 1);
  });

  it("returns the reorder breakdown and newest stock counts on alerts", async () => {
    const tenantId = "T-SECOND-BREAKDOWN";
    await seed(tenantId, ["S-SECOND-BREAKDOWN"], ["P-SECOND-BREAKDOWN"]);
    await database.prepare("INSERT INTO stock_snapshots(store_id,product_id,on_hand,in_transit,on_order,as_of,tenant_id) VALUES(?,?,?,?,?,?,?)").bind("S-SECOND-BREAKDOWN", "P-SECOND-BREAKDOWN", 3, 4, 2, "2026-12-25", tenantId).run();
    await seedSales(tenantId, "S-SECOND-BREAKDOWN", "P-SECOND-BREAKDOWN", [["2026-12-20", 100]]);
    const deps = createDeps({ DB: database, ASSETS: { fetch: async () => new Response() } }, tenantId);
    for (const [date, quantity] of [["2026-12-23", 2], ["2026-12-24", 1]])
      await handleApi(request("/api/imports", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind: "stocktake", csv: `JAN,店舗,実在庫数,棚卸日\n4900000000001,S-SECOND-BREAKDOWN,${quantity},${date}`, mapping: { jan: "JAN", store: "店舗", countedQuantity: "実在庫数", countedOn: "棚卸日" } }) }), deps);
    const alerts = await getAlerts(tenantId);
    const alert = alerts.find(value => value.storeId === "S-SECOND-BREAKDOWN" && ["shortage-risk", "reorder-point-breach"].includes(value.kind));
    expect(alert?.reorderBreakdown).toEqual(expect.objectContaining({ onHand: 1, inTransit: 4, onOrder: 2, effectiveStock: 7, leadTimeSource: "default" }));
    expect(alert?.reorderBreakdown?.orderQuantity).toBe(Math.ceil(Math.max(0, (alert?.reorderBreakdown?.targetStock ?? 0) - 7)));
    expect(alert?.stockCounts?.map(value => value.countedOn)).toEqual(["2026-12-24", "2026-12-23"]);
  });

  it("raises demand only for an eligible pair's no-sale stockout day", async () => {
    const baselineTenant = "T-SECOND-DEMAND-BASE";
    const stockoutTenant = "T-SECOND-DEMAND-OUT";
    const salesBaseTenant = "T-SECOND-DEMAND-SALE-BASE";
    const salesStockoutTenant = "T-SECOND-DEMAND-SALE-OUT";
    const monthlyBaseTenant = "T-SECOND-DEMAND-MONTH-BASE";
    const monthlyStockoutTenant = "T-SECOND-DEMAND-MONTH-OUT";
    await seed(baselineTenant, ["S-SECOND-DEMAND-BASE"], ["P-SECOND-DEMAND-BASE"]);
    await seed(stockoutTenant, ["S-SECOND-DEMAND-OUT"], ["P-SECOND-DEMAND-OUT"]);
    await seed(salesBaseTenant, ["S-SECOND-DEMAND-SALE-BASE"], ["P-SECOND-DEMAND-SALE-BASE"]);
    await seed(salesStockoutTenant, ["S-SECOND-DEMAND-SALE-OUT"], ["P-SECOND-DEMAND-SALE-OUT"]);
    await seed(monthlyBaseTenant, ["S-SECOND-DEMAND-MONTH-BASE"], ["P-SECOND-DEMAND-MONTH-BASE"]);
    await seed(monthlyStockoutTenant, ["S-SECOND-DEMAND-MONTH-OUT"], ["P-SECOND-DEMAND-MONTH-OUT"]);
    for (const [tenantId, suffix] of [[baselineTenant, "BASE"], [stockoutTenant, "OUT"], [salesBaseTenant, "SALE-BASE"], [salesStockoutTenant, "SALE-OUT"], [monthlyBaseTenant, "MONTH-BASE"], [monthlyStockoutTenant, "MONTH-OUT"]]) {
      await database.prepare("INSERT INTO stock_snapshots(store_id,product_id,on_hand,in_transit,on_order,as_of,tenant_id) VALUES(?,?,?,?,?,?,?)").bind(`S-SECOND-DEMAND-${suffix}`, `P-SECOND-DEMAND-${suffix}`, 0, 0, 0, "2026-12-25", tenantId).run();
    }
    await database.prepare("INSERT INTO stock_daily(tenant_id,store_id,product_id,stock_date,on_hand) VALUES(?,?,?,?,?)").bind(stockoutTenant, "S-SECOND-DEMAND-OUT", "P-SECOND-DEMAND-OUT", "2026-12-02", 0).run();
    await database.prepare("INSERT INTO stock_daily(tenant_id,store_id,product_id,stock_date,on_hand) VALUES(?,?,?,?,?)").bind(salesStockoutTenant, "S-SECOND-DEMAND-SALE-OUT", "P-SECOND-DEMAND-SALE-OUT", "2026-12-02", 0).run();
    await database.prepare("INSERT INTO stock_daily(tenant_id,store_id,product_id,stock_date,on_hand) VALUES(?,?,?,?,?)").bind(monthlyStockoutTenant, "S-SECOND-DEMAND-MONTH-OUT", "P-SECOND-DEMAND-MONTH-OUT", "2026-12-02", 0).run();
    await seedSales(baselineTenant, "S-SECOND-DEMAND-BASE", "P-SECOND-DEMAND-BASE", [["2026-12-01", 10], ["2026-12-03", 10]]);
    await seedSales(stockoutTenant, "S-SECOND-DEMAND-OUT", "P-SECOND-DEMAND-OUT", [["2026-12-01", 10], ["2026-12-03", 10]]);
    await seedSales(salesBaseTenant, "S-SECOND-DEMAND-SALE-BASE", "P-SECOND-DEMAND-SALE-BASE", [["2026-12-01", 10], ["2026-12-02", 10], ["2026-12-03", 10]]);
    await seedSales(salesStockoutTenant, "S-SECOND-DEMAND-SALE-OUT", "P-SECOND-DEMAND-SALE-OUT", [["2026-12-01", 10], ["2026-12-02", 10], ["2026-12-03", 10]]);
    await seedSales(monthlyBaseTenant, "S-SECOND-DEMAND-MONTH-BASE", "P-SECOND-DEMAND-MONTH-BASE", [["2026-11-01", 10], ["2026-12-01", 10]]);
    await seedSales(monthlyStockoutTenant, "S-SECOND-DEMAND-MONTH-OUT", "P-SECOND-DEMAND-MONTH-OUT", [["2026-11-01", 10], ["2026-12-01", 10]]);
    await recomputeAlertsThroughStockImport(baselineTenant, "S-SECOND-DEMAND-BASE");
    await recomputeAlertsThroughStockImport(stockoutTenant, "S-SECOND-DEMAND-OUT");
    await recomputeAlertsThroughStockImport(salesBaseTenant, "S-SECOND-DEMAND-SALE-BASE");
    await recomputeAlertsThroughStockImport(salesStockoutTenant, "S-SECOND-DEMAND-SALE-OUT");
    await recomputeAlertsThroughStockImport(monthlyBaseTenant, "S-SECOND-DEMAND-MONTH-BASE");
    await recomputeAlertsThroughStockImport(monthlyStockoutTenant, "S-SECOND-DEMAND-MONTH-OUT");
    const baseline = (await getAlerts(baselineTenant)).find(value => value.storeId === "S-SECOND-DEMAND-BASE" && value.reorderBreakdown)?.reorderBreakdown?.dailyDemand;
    const raised = (await getAlerts(stockoutTenant)).find(value => value.storeId === "S-SECOND-DEMAND-OUT" && value.reorderBreakdown)?.reorderBreakdown?.dailyDemand;
    const salesBase = (await getAlerts(salesBaseTenant)).find(value => value.storeId === "S-SECOND-DEMAND-SALE-BASE" && value.reorderBreakdown)?.reorderBreakdown?.dailyDemand;
    const salesOnStockout = (await getAlerts(salesStockoutTenant)).find(value => value.storeId === "S-SECOND-DEMAND-SALE-OUT" && value.reorderBreakdown)?.reorderBreakdown?.dailyDemand;
    const monthlyBase = (await getAlerts(monthlyBaseTenant)).find(value => value.storeId === "S-SECOND-DEMAND-MONTH-BASE" && value.reorderBreakdown)?.reorderBreakdown?.dailyDemand;
    const monthlyOnly = (await getAlerts(monthlyStockoutTenant)).find(value => value.storeId === "S-SECOND-DEMAND-MONTH-OUT" && value.reorderBreakdown)?.reorderBreakdown?.dailyDemand;
    expect(raised).toBeGreaterThan(baseline ?? 0);
    expect(salesOnStockout).toBeCloseTo(salesBase ?? 0, 10);
    expect(monthlyOnly).toBeCloseTo(monthlyBase ?? 0, 10);
  });

  it("returns the exact stockout rate for the 28-day sales window and store filter", async () => {
    vi.setSystemTime(new Date("2026-12-25T12:00:00Z"));
    const tenantId = "T-SECOND-RATE";
    await seed(tenantId, ["S-SECOND-RATE-A", "S-SECOND-RATE-B"], ["P-SECOND-RATE-A", "P-SECOND-RATE-B", "P-SECOND-RATE-C"]);
    const pairs = [["S-SECOND-RATE-A", "P-SECOND-RATE-A"], ["S-SECOND-RATE-A", "P-SECOND-RATE-B"], ["S-SECOND-RATE-B", "P-SECOND-RATE-C"]];
    for (const [storeId, productId] of pairs) {
      await seedSales(tenantId, storeId, productId, [["2026-12-20", 1]]);
      await database.prepare("INSERT INTO stock_snapshots(store_id,product_id,on_hand,in_transit,on_order,as_of,tenant_id) VALUES(?,?,?,?,?,?,?)").bind(storeId, productId, 1, 0, 0, "2026-12-25", tenantId).run();
    }
    await database.prepare("UPDATE stock_snapshots SET on_hand=0 WHERE tenant_id=? AND store_id=? AND product_id=?").bind(tenantId, "S-SECOND-RATE-B", "P-SECOND-RATE-C").run();
    await database.prepare("INSERT INTO stock_daily(tenant_id,store_id,product_id,stock_date,on_hand) VALUES(?,?,?,?,?)").bind(tenantId, "S-SECOND-RATE-A", "P-SECOND-RATE-A", "2026-12-20", 0).run();
    await database.prepare("INSERT INTO stock_daily(tenant_id,store_id,product_id,stock_date,on_hand) VALUES(?,?,?,?,?)").bind(tenantId, "S-SECOND-RATE-A", "P-SECOND-RATE-A", "2026-12-21", 1).run();
    const deps = createDeps({ DB: database, ASSETS: { fetch: async () => new Response() } }, tenantId);
    const all = await (await handleApi(request("/api/alerts/summary"), deps)).json() as { stockoutRate?: number | null };
    const filtered = await (await handleApi(request("/api/alerts/summary?storeId=S-SECOND-RATE-A"), deps)).json() as { stockoutRate?: number | null };
    expect(all.stockoutRate).toBeCloseTo(1 / 2, 10);
    expect(filtered.stockoutRate).toBeCloseTo(1 / 4, 10);
  });

  it("counts sales from the previous month within the 28-day window and excludes older sales with and without asOf", async () => {
    vi.setSystemTime(new Date("2026-12-25T12:00:00Z"));
    const tenantId = "T-SECOND-RATE-WINDOW";
    await seed(tenantId, ["S-SECOND-RATE-WINDOW"], ["P-SECOND-RATE-WINDOW-RECENT", "P-SECOND-RATE-WINDOW-OLD", "P-SECOND-RATE-WINDOW-CURRENT"]);
    const storeId = "S-SECOND-RATE-WINDOW";
    const pairs = [
      ["P-SECOND-RATE-WINDOW-RECENT", "2026-11-30", 0],
      ["P-SECOND-RATE-WINDOW-OLD", "2026-11-27", 0],
      ["P-SECOND-RATE-WINDOW-CURRENT", "2026-12-20", 1],
    ] as const;
    for (const [productId, soldOn, onHand] of pairs) {
      await seedSales(tenantId, storeId, productId, [[soldOn, 1]]);
      await database.prepare("INSERT INTO stock_snapshots(store_id,product_id,on_hand,in_transit,on_order,as_of,tenant_id) VALUES(?,?,?,?,?,?,?)").bind(storeId, productId, onHand, 0, 0, "2026-12-25", tenantId).run();
      await database.prepare("INSERT INTO stock_daily(tenant_id,store_id,product_id,stock_date,on_hand) VALUES(?,?,?,?,?)").bind(tenantId, storeId, productId, soldOn, onHand).run();
    }
    const deps = createDeps({ DB: database, ASSETS: { fetch: async () => new Response() } }, tenantId);
    const current = await (await handleApi(request("/api/alerts/summary"), deps)).json() as { stockoutRate?: number | null };
    const dated = await (await handleApi(request("/api/alerts/summary?asOf=2026-12-25"), deps)).json() as { stockoutRate?: number | null };
    expect(current.stockoutRate).toBeCloseTo(1 / 2, 10);
    expect(dated.stockoutRate).toBeCloseTo(1 / 2, 10);
  });

  it("an ordinary stock import writes stock_daily for each store, product and date, and a zero on-hand day enters the stockout rate", async () => {
    vi.setSystemTime(new Date("2026-12-25T12:00:00Z"));
    const tenantId = "T-SECOND-STOCK-DAILY-IMPORT";
    const storeIds = ["S-SECOND-STOCK-DAILY-A", "S-SECOND-STOCK-DAILY-B"];
    const productId = "P-SECOND-STOCK-DAILY";
    await seed(tenantId, storeIds, [productId]);
    await seedSales(tenantId, storeIds[0], productId, [["2026-12-22", 1], ["2026-12-24", 1]]);
    const importedRows = [
      [storeIds[0], "1"], [storeIds[0], "0"], [storeIds[0], "1"],
      [storeIds[1], "2"], [storeIds[1], "3"], [storeIds[1], "4"],
    ];
    const csv = ["JAN,店舗,日付,在庫数", ...importedRows.map(([storeId, onHand], index) => `4900000000001,${storeId},2026/12/${String(index % 3 + 22).padStart(2, "0")},${onHand}`)].join("\n");
    const response = await handleApi(request("/api/imports", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind: "stock", csv, mapping: { jan: "JAN", store: "店舗", date: "日付", onHand: "在庫数" } }) }), createDeps({ DB: database, ASSETS: { fetch: async () => new Response() } }, tenantId));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ inserted: 6, duplicates: 0, rejected: [] });
    expect((await database.prepare("SELECT store_id,product_id,stock_date,on_hand FROM stock_daily WHERE tenant_id=? ORDER BY store_id,product_id,stock_date").bind(tenantId).all()).results).toEqual([
      { store_id: storeIds[0], product_id: productId, stock_date: "2026-12-22", on_hand: 1 },
      { store_id: storeIds[0], product_id: productId, stock_date: "2026-12-23", on_hand: 0 },
      { store_id: storeIds[0], product_id: productId, stock_date: "2026-12-24", on_hand: 1 },
      { store_id: storeIds[1], product_id: productId, stock_date: "2026-12-22", on_hand: 2 },
      { store_id: storeIds[1], product_id: productId, stock_date: "2026-12-23", on_hand: 3 },
      { store_id: storeIds[1], product_id: productId, stock_date: "2026-12-24", on_hand: 4 },
    ]);
    const summary = await handleApi(request("/api/alerts/summary"), createDeps({ DB: database, ASSETS: { fetch: async () => new Response() } }, tenantId));
    expect(summary.status).toBe(200);
    expect((await summary.json() as { stockoutRate: number }).stockoutRate).toBeCloseTo(1 / 3, 10);
  });

  it("does not write stock_daily for a sales line import", async () => {
    const tenantId = "T-SECOND-LINE-IMPORT";
    await seed(tenantId, ["S-SECOND-LINE"], ["P-SECOND-LINE"]);
    await database.prepare("UPDATE stores SET code=? WHERE id=? AND tenant_id=?").bind("STORE-SECOND-LINE", "S-SECOND-LINE", tenantId).run();
    await database.prepare("UPDATE products SET jan=? WHERE id=? AND tenant_id=?").bind("4900000000001", "P-SECOND-LINE", tenantId).run();
    const csv = "取引明細ID,取引日時,店舗コード,商品コード,商品名,部門名,数量,販売単価,値引き後計\nTX-SECOND-LINE,2026/12/20 09:00:00,STORE-SECOND-LINE,4900000000001,Test,book,2,100,200";
    const response = await handleApi(request("/api/imports", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind: "sales", csv }) }), createDeps({ DB: database, ASSETS: { fetch: async () => new Response() } }, tenantId));
    expect(response.status).toBe(200);
    const history = await database.prepare("SELECT COUNT(*) AS count FROM stock_daily WHERE tenant_id=?").bind(tenantId).first<{ count: number }>();
    expect(history?.count).toBe(0);
  });
});
