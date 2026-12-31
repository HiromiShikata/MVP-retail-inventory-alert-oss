import { env } from "cloudflare:test";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { createDeps } from "../composition";
import { handleApi } from "../adapter/http/router";

const migrations = import.meta.glob("../../../migrations/*.sql", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const database = env.DB;
const tenantId = "T-FOUR-WEEK-WINDOW";
const productId = "P-FOUR-WEEK-WINDOW";
const storeId = "S-FOUR-WEEK-WINDOW";
const asOf = "2026-12-21";
const request = (path: string) => new Request(`https://test.local${path}`);

const applyMigrations = async () => {
  for (const sql of Object.entries(migrations).sort(([left], [right]) => left.localeCompare(right)).map(([, value]) => value)) {
    const statements = sql.split(";").map(value => value.trim()).filter(Boolean);
    for (let index = 0; index < statements.length; index += 50) await database.batch(statements.slice(index, index + 50).map(statement => database.prepare(statement)));
  }
};

describe("four-week sales window through D1-backed product and alert reads", () => {
  beforeAll(async () => {
    vi.setSystemTime(new Date(`${asOf}T12:00:00.000Z`));
    await applyMigrations();
    await database.batch([
      database.prepare("INSERT INTO tenants(id,name,created_at) VALUES(?,?,?)").bind(tenantId, tenantId, asOf),
      database.prepare("INSERT INTO stores(id,name,tenant_id) VALUES(?,?,?)").bind(storeId, storeId, tenantId),
      database.prepare("INSERT INTO products(id,name,code,jan,department,condition,price,lead_time_days,safety_stock,target_stock,tenant_id) VALUES(?,?,?,?,?,?,?,?,?,?,?)").bind(productId, productId, productId, productId, "book", "new", 100, 7, 1, 10, tenantId),
      database.prepare("INSERT INTO stock_snapshots(store_id,product_id,on_hand,in_transit,on_order,as_of,tenant_id) VALUES(?,?,?,?,?,?,?)").bind(storeId, productId, 0, 0, 0, asOf, tenantId),
      database.prepare("INSERT INTO alerts(id,kind,product_id,store_id,status,created_at,tenant_id) VALUES(?,?,?,?,?,?,?)").bind("A-FOUR-WEEK-WINDOW", "reorder-point-breach", productId, storeId, "未対応", asOf, tenantId),
    ]);
    const sales = Array.from({ length: 85 }, (_, index) => {
      const soldOn = new Date(Date.parse(`${asOf}T00:00:00Z`) - (84 - index) * 86400000).toISOString().slice(0, 10);
      return [soldOn, database.prepare("INSERT INTO sales_daily(store_id,product_id,sold_on,quantity,tenant_id) VALUES(?,?,?,?,?)").bind(storeId, productId, soldOn, 1, tenantId), database.prepare("INSERT INTO sales_daily_weekday(store_id,product_id,sold_on,quantity,tenant_id) VALUES(?,?,?,?,?)").bind(storeId, productId, soldOn, 1, tenantId)] as const;
    });
    const statements = sales.flatMap(([, daily, weekday]) => [daily, weekday]);
    for (let index = 0; index < statements.length; index += 50) await database.batch(statements.slice(index, index + 50));
    await createDeps({ DB: database, ASSETS: { fetch: async () => new Response() }, DEMAND_FORECAST_ENABLED: "true" }, tenantId).sales.upsert({ storeId, productId, soldOn: asOf, quantity: 1 });
  });

  it("returns the same prior-day 28-day boundaries and aligned weekly bars in all four D1 read paths", async () => {
    const deps = createDeps({ DB: database, ASSETS: { fetch: async () => new Response() }, DEMAND_FORECAST_ENABLED: "true" }, tenantId);
    const read = async (path: string, api: string) => {
      const response = await handleApi(request(path), deps, undefined, undefined, undefined, true);
      expect(response.status).toBe(200);
      const body = await response.json() as Record<string, unknown> | Record<string, unknown>[];
      const row = Array.isArray(body) ? body.find(value => value.id === productId || value.productId === productId) : body;
      expect(row).toBeTruthy();
      expect(row).toMatchObject({ recent4WeeksSales: 28, previous4WeeksSales: 28 });
      if (api !== "alert") expect((row as { weeklySales: number[] }).weeklySales).toEqual(Array.from({ length: 12 }, () => 7));
      return row;
    };
    await read("/api/products", "list");
    await read(`/api/products/${productId}`, "detail");
    await read(`/api/products?asOf=${asOf}`, "as-of list");
    await read("/api/alerts", "alert");
  });
});
