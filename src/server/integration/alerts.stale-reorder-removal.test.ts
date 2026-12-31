import { env } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { handleApi } from "../adapter/http/router";
import { createDeps } from "../composition";

type MigrationMap = Record<string, string>;
declare global { interface ImportMeta { glob: (pattern: string, options: { query: string; import: "default"; eager: true }) => MigrationMap; } }

const migrations = import.meta.glob("../../../migrations/*.sql", { query: "?raw", import: "default", eager: true });
const database = env.DB;
const request = (path: string, init?: RequestInit) => new Request(`https://test.local${path}`, init);
const tenantId = "T-STALE-REORDER";
const storeId = "S-STALE-REORDER";
const productIds = {
  stale: "P-STALE-REORDER",
  holding: "P-HOLDING-REORDER",
  stagnation: "P-STAGNATION-REORDER",
};

const applyMigrations = async () => {
  for (const sql of Object.entries(migrations).sort(([left], [right]) => left.localeCompare(right)).map(([, value]) => value)) {
    const statements = sql.split(";").map((value) => value.trim()).filter(Boolean);
    for (let index = 0; index < statements.length; index += 50)
      await database.batch(statements.slice(index, index + 50).map((statement) => database.prepare(statement)));
  }
};

const seed = async () => {
  await database.batch([
    database.prepare("DELETE FROM alerts WHERE tenant_id=?").bind(tenantId),
    database.prepare("DELETE FROM sales_daily_weekday WHERE tenant_id=?").bind(tenantId),
    database.prepare("DELETE FROM sales_daily WHERE tenant_id=?").bind(tenantId),
    database.prepare("DELETE FROM sales_product_year WHERE tenant_id=?").bind(tenantId),
    database.prepare("DELETE FROM stock_snapshots WHERE tenant_id=?").bind(tenantId),
    database.prepare("DELETE FROM products WHERE tenant_id=?").bind(tenantId),
    database.prepare("DELETE FROM stores WHERE tenant_id=?").bind(tenantId),
    database.prepare("DELETE FROM tenants WHERE id=?").bind(tenantId),
  ]);
  await database.prepare("INSERT INTO tenants(id,name,created_at) VALUES(?,?,?)").bind(tenantId, tenantId, "2026-12-25").run();
  await database.prepare("INSERT INTO stores(id,name,tenant_id) VALUES(?,?,?)").bind(storeId, storeId, tenantId).run();
  for (const [index, productId] of Object.values(productIds).entries()) {
    await database.prepare("INSERT INTO products(id,name,code,jan,department,condition,price,lead_time_days,safety_stock,target_stock,tenant_id) VALUES(?,?,?,?,?,?,?,?,?,?,?)").bind(productId, productId, `C-${productId}`, `4900000000${String(index + 1).padStart(3, "0")}`, "book", "new", 100, 7, 2, 10, tenantId).run();
    const onHand = productId === productIds.stagnation ? 12 : 0;
    await database.prepare("INSERT INTO stock_snapshots(store_id,product_id,on_hand,in_transit,on_order,as_of,tenant_id) VALUES(?,?,?,?,?,?,?)").bind(storeId, productId, onHand, 0, 0, "2026-12-25", tenantId).run();
    if (productId !== productIds.stagnation) {
      await database.prepare("INSERT INTO sales_daily(store_id,product_id,sold_on,quantity,tenant_id) VALUES(?,?,?,?,?)").bind(storeId, productId, "2026-12-20", 10, tenantId).run();
      await database.prepare("INSERT INTO sales_daily_weekday(store_id,product_id,sold_on,quantity,tenant_id) VALUES(?,?,?,?,?)").bind(storeId, productId, "2026-12-20", 10, tenantId).run();
      await database.prepare("INSERT INTO sales_product_year SELECT product_id,substr(sold_on,1,4),tenant_id,SUM(quantity),json_group_array(json_object('storeId',store_id,'productId',product_id,'soldOn',sold_on,'quantity',quantity) ORDER BY rowid) FROM sales_daily_weekday WHERE tenant_id=? AND product_id=? GROUP BY product_id,substr(sold_on,1,4),tenant_id").bind(tenantId, productId).run();
    }
  }
};

const deps = () => createDeps({ DB: database, ASSETS: { fetch: async () => new Response() } }, tenantId);
const getJson = async <T>(path: string) => {
  const response = await handleApi(request(path), deps());
  expect(response.status).toBe(200);
  return await response.json() as T;
};

describe("stale reorder alerts through the D1 API", () => {
  beforeAll(async () => { await applyMigrations(); await seed(); });

  it("removes stale breach and shortage alerts from alerts and dashboard while retaining active and unrelated alerts", async () => {
    const initial = await getJson<{ id: string; kind: string; productId: string; status: string }[]>("/api/alerts");
    const stale = initial.filter((alert) => alert.productId === productIds.stale && ["shortage-risk", "reorder-point-breach"].includes(alert.kind));
    const holding = initial.find((alert) => alert.productId === productIds.holding && alert.kind === "reorder-point-breach");
    const stagnation = initial.find((alert) => alert.productId === productIds.stagnation && alert.kind === "stagnation");
    expect(stale).toHaveLength(2);
    expect(holding).toBeDefined();
    expect(stagnation).toBeDefined();

    const statusResponse = await handleApi(request(`/api/alerts/${stale[0]!.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ status: "対応中" }) }), deps());
    expect(statusResponse.status).toBe(200);

    const importResponse = await handleApi(request("/api/imports", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind: "stock", csv: `JAN,店舗,日付,在庫数\n4900000000001,${storeId},2026/12/25,20`, mapping: { jan: "JAN", store: "店舗", date: "日付", onHand: "在庫数" } }) }), deps());
    expect(importResponse.status).toBe(200);

    const after = await getJson<{ id: string; kind: string; productId: string; status: string }[]>("/api/alerts");
    expect(after.filter((alert) => alert.productId === productIds.stale && ["shortage-risk", "reorder-point-breach"].includes(alert.kind))).toEqual([]);
    expect(after.find((alert) => alert.id === holding?.id)).toMatchObject({ id: holding?.id, status: holding?.status, kind: holding?.kind });
    expect(after.find((alert) => alert.id === stagnation?.id)).toMatchObject({ id: stagnation?.id, status: stagnation?.status, kind: "stagnation" });

    const dashboard = await getJson<{ summary: { toPurchase: { count: number }; shortageRisk: { count: number } }; toPurchase: { productId: string }[] }>("/api/dashboard");
    expect(dashboard.toPurchase.some((alert) => alert.productId === productIds.stale)).toBe(false);
    expect(dashboard.summary.toPurchase.count).toBe(1);
    expect(dashboard.summary.shortageRisk.count).toBe(1);
  });
});
