import { env } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { handleApi } from "../adapter/http/router";
import { createDeps } from "../composition";

type MigrationMap = Record<string, string>;
declare global { interface ImportMeta { glob: (pattern: string, options: { query: string; import: "default"; eager: true }) => MigrationMap; } }

const migrations = import.meta.glob("../../../migrations/*.sql", { query: "?raw", import: "default", eager: true });
const database = env.DB;
const tenantId = "T-I38619-ASOF";
const storeId = "S-I38619-ASOF";
const productIds = { stale: "P-I38619-STALE", count: "P-I38619-COUNT", rateA: "P-I38619-RATE-A", rateB: "P-I38619-RATE-B" };
const request = (path: string, init?: RequestInit) => new Request(`https://test.local${path}`, init);
const deps = () => createDeps({ DB: database, ASSETS: { fetch: async () => new Response() } }, tenantId);
const call = (path: string, init?: RequestInit) => handleApi(request(path, init), deps());

const applyMigration = async (sql: string) => {
  const statements = sql.split(";").map((value) => value.trim()).filter(Boolean);
  for (let index = 0; index < statements.length; index += 50)
    await database.batch(statements.slice(index, index + 50).map((statement) => database.prepare(statement)));
};

const insertStock = async (productId: string, onHand: number, asOf: string) => {
  await database.batch([
    database.prepare("INSERT INTO stock_snapshots(store_id,product_id,on_hand,in_transit,on_order,as_of,tenant_id) VALUES(?,?,?,?,?,?,?)").bind(storeId, productId, onHand, 0, 0, asOf, tenantId),
    database.prepare("INSERT INTO stock_movements(tenant_id,store_id,product_id,occurred_on,kind,on_hand_delta,in_transit_delta,on_order_delta) VALUES(?,?,?,?,?,?,?,?)").bind(tenantId, storeId, productId, asOf, "opening", onHand, 0, 0),
  ]);
};

describe("inventory theory as-of API", () => {
  beforeAll(async () => {
    for (const [, sql] of Object.entries(migrations).sort(([left], [right]) => left.localeCompare(right))) await applyMigration(sql);
    for (const table of ["alerts", "sales_daily", "sales_daily_weekday", "stock_movements", "stock_snapshots", "stock_daily", "stock_counts", "products", "stores"]) await database.prepare(`DELETE FROM ${table} WHERE tenant_id=?`).bind(tenantId).run();
    await database.prepare("INSERT INTO stores(id,name,tenant_id,code) VALUES(?,?,?,?)").bind(storeId, "As-of store", tenantId, "I38619").run();
    const products = [
      [productIds.stale, "Stale", "J-I38619-STALE", 10],
      [productIds.count, "Count", "J-I38619-COUNT", 10],
      [productIds.rateA, "Rate A", "J-I38619-RATE-A", 10],
      [productIds.rateB, "Rate B", "J-I38619-RATE-B", 10],
    ];
    for (const [id, name, jan, targetStock] of products)
      await database.prepare("INSERT INTO products(id,name,code,jan,department,condition,price,lead_time_days,safety_stock,target_stock,tenant_id) VALUES(?,?,?,?,?,?,?,?,?,?,?)").bind(id, name, `C-${id}`, jan, "book", "new", 100, 7, 1, targetStock, tenantId).run();
    await insertStock(productIds.stale, 10, "2026-12-01");
    await insertStock(productIds.count, 8, "2026-12-20");
    await insertStock(productIds.rateA, 4, "2026-12-20");
    await insertStock(productIds.rateB, 0, "2026-12-20");
    await database.prepare("INSERT INTO sales_daily(store_id,product_id,sold_on,quantity,tenant_id) VALUES(?,?,?,?,?)").bind(storeId, productIds.count, "2026-12-10", 100, tenantId).run();
    await database.prepare("INSERT INTO sales_daily(store_id,product_id,sold_on,quantity,tenant_id) VALUES(?,?,?,?,?)").bind(storeId, productIds.count, "2026-12-26", 100, tenantId).run();
    for (const [productId, soldOn, quantity] of [[productIds.rateA, "2026-12-05", 5], [productIds.rateA, "2026-12-26", 9], [productIds.rateB, "2026-12-06", 3]] as [string, string, number][]) await database.prepare("INSERT INTO sales_daily(store_id,product_id,sold_on,quantity,tenant_id) VALUES(?,?,?,?,?)").bind(storeId, productId, soldOn, quantity, tenantId).run();
    await database.prepare("INSERT INTO alerts(id,kind,product_id,store_id,status,created_at,tenant_id) VALUES(?,?,?,?,?,?,?)").bind("A-I38619-STALE", "reorder-point-breach", productIds.stale, storeId, "対応中", "2026-12-01", tenantId).run();
    await database.prepare("INSERT INTO alerts(id,kind,product_id,store_id,status,created_at,tenant_id) VALUES(?,?,?,?,?,?,?)").bind("A-I38619-COUNT", "reorder-point-breach", productIds.count, storeId, "未対応", "2026-12-20", tenantId).run();
    await database.batch([
      database.prepare("INSERT INTO stock_counts(tenant_id,store_id,product_id,counted_on,book_quantity,counted_quantity,difference,recorded_at) VALUES(?,?,?,?,?,?,?,?)").bind(tenantId, storeId, productIds.count, "2026-12-20", 8, 7, -1, "2026-12-20T00:00:00Z"),
      database.prepare("INSERT INTO stock_counts(tenant_id,store_id,product_id,counted_on,book_quantity,counted_quantity,difference,recorded_at) VALUES(?,?,?,?,?,?,?,?)").bind(tenantId, storeId, productIds.count, "2026-12-26", 8, 6, -2, "2026-12-26T00:00:00Z"),
      database.prepare("INSERT INTO stock_daily(tenant_id,store_id,product_id,stock_date,on_hand) VALUES(?,?,?,?,?)").bind(tenantId, storeId, productIds.rateA, "2026-12-10", 0),
      database.prepare("INSERT INTO stock_daily(tenant_id,store_id,product_id,stock_date,on_hand) VALUES(?,?,?,?,?)").bind(tenantId, storeId, productIds.rateA, "2026-12-11", 4),
      database.prepare("INSERT INTO stock_daily(tenant_id,store_id,product_id,stock_date,on_hand) VALUES(?,?,?,?,?)").bind(tenantId, storeId, productIds.rateA, "2026-12-26", 0),
    ]);
  });

  it("keeps persisted alerts unchanged while as-of alerts and dashboard omit a stale breach", async () => {
    const before = (await database.prepare("SELECT id,kind,status,created_at FROM alerts WHERE tenant_id=? ORDER BY id").bind(tenantId).all()).results;
    const alerts = await call("/api/alerts?asOf=2026-12-01");
    expect(alerts.status).toBe(200);
    expect((await alerts.json() as { id: string }[]).some((alert) => alert.id === "A-I38619-STALE")).toBe(false);
    const dashboard = await call("/api/dashboard?asOf=2026-12-01");
    expect(dashboard.status).toBe(200);
    expect((await database.prepare("SELECT id,kind,status,created_at FROM alerts WHERE tenant_id=? ORDER BY id").bind(tenantId).all()).results).toEqual(before);
  });

  it("returns only stock counts counted on or before asOf", async () => {
    const response = await call("/api/alerts?asOf=2026-12-25");
    expect(response.status).toBe(200);
    const alert = (await response.json() as { productId: string; stockCounts: { countedOn: string }[] }[]).find((row) => row.productId === productIds.count);
    expect(alert?.stockCounts).toEqual([{ countedOn: "2026-12-20", bookQuantity: 8, countedQuantity: 7, difference: -1, storeId, productId: productIds.count }]);
  });

  it("calculates stockoutRate for the 28 days ending at asOf", async () => {
    const response = await call("/api/alerts/summary?asOf=2026-12-25");
    expect(response.status).toBe(200);
    expect((await response.json() as { stockoutRate?: number }).stockoutRate).toBe(0.5);
  });

  it("uses the stocktake quantity at its date but not on the previous date", async () => {
    const imported = await call("/api/imports", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind: "stocktake", csv: "JAN,店舗,実在庫数,棚卸日\nJ-I38619-COUNT,S-I38619-ASOF,2,2026-12-25", mapping: { jan: "JAN", store: "店舗", countedQuantity: "実在庫数", countedOn: "棚卸日" } }) });
    expect(imported.status).toBe(200);
    expect(await imported.json()).toEqual({ inserted: 1, duplicates: 0, rejected: [] });
    const before = await call("/api/alerts?asOf=2026-12-24");
    const after = await call("/api/alerts?asOf=2026-12-25");
    const findCount = async (response: Response) => (await response.json() as { productId: string; reorderBreakdown?: { onHand: number } }[]).find((row) => row.productId === productIds.count)?.reorderBreakdown?.onHand;
    expect(await findCount(before)).toBe(8);
    expect(await findCount(after)).toBe(2);
  });

  it("creates the quantity shown by the selected alert read", async () => {
    const alerts = await call("/api/alerts?asOf=2026-12-20");
    const alert = (await alerts.json() as { id: string; productId: string; reorderBreakdown?: { orderQuantity: number } }[]).find((row) => row.id === "A-I38619-COUNT");
    expect(alert?.reorderBreakdown?.orderQuantity).toBeDefined();
    const order = await call(`/api/alerts/${alert!.id}/order?asOf=2026-12-20`, { method: "POST" });
    expect(order.status).toBe(200);
    expect((await order.json() as { lines: { quantity: number }[] }).lines[0]?.quantity).toBe(alert?.reorderBreakdown?.orderQuantity);
  });
});
