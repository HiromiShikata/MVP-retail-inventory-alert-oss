import { env } from "cloudflare:test";
import { beforeAll, describe, expect, it, vi } from "vitest";

import { D1Deps } from "../adapter/d1";
import { handleApi } from "../adapter/http/router";
import { createDeps } from "../composition";
import { seedFictionalTrendFixture } from "./fictionalTrendFixture";

type MigrationMap = Record<string, string>;
declare global { interface ImportMeta { glob: (pattern: string, options: { query: string; import: "default"; eager: true }) => MigrationMap } }

const migrations = import.meta.glob("../../../migrations/*.sql", { query: "?raw", import: "default", eager: true });
const database = env.DB;
const tenantId = "T-REAL-WRITE-FORECAST";
const storeId = "S-REAL-WRITE-FORECAST";
const productId = "P-REAL-WRITE-FORECAST";
const noSalesProductId = "P-REAL-WRITE-NONE";
const asOf = "2026-12-21";
const request = (path: string) => new Request(`https://test.local${path}`);

const applyMigrations = async () => {
  for (const sql of Object.entries(migrations).sort(([left], [right]) => left.localeCompare(right)).map(([, value]) => value)) {
    const statements = sql.split(";").map((value) => value.trim()).filter(Boolean);
    for (let index = 0; index < statements.length; index += 50)
      await database.batch(statements.slice(index, index + 50).map((statement) => database.prepare(statement)));
  }
};

const seedBase = async () => {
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
  await database.batch([
    database.prepare("INSERT INTO products(id,name,code,jan,department,condition,price,lead_time_days,safety_stock,target_stock,tenant_id) VALUES(?,?,?,?,?,?,?,?,?,?,?)").bind(productId, productId, "C-REAL-WRITE", "J-REAL-WRITE", "book", "new", 100, 7, 2, 10, tenantId),
    database.prepare("INSERT INTO products(id,name,code,jan,department,condition,price,lead_time_days,safety_stock,target_stock,tenant_id) VALUES(?,?,?,?,?,?,?,?,?,?,?)").bind(noSalesProductId, noSalesProductId, "C-REAL-WRITE-NONE", "J-REAL-WRITE-NONE", "book", "new", 100, 7, 2, 10, tenantId),
    database.prepare("INSERT INTO stock_snapshots(store_id,product_id,on_hand,in_transit,on_order,as_of,tenant_id) VALUES(?,?,?,?,?,?,?)").bind(storeId, productId, 5, 0, 0, asOf, tenantId),
    database.prepare("INSERT INTO stock_snapshots(store_id,product_id,on_hand,in_transit,on_order,as_of,tenant_id) VALUES(?,?,?,?,?,?,?)").bind(storeId, noSalesProductId, 5, 0, 0, asOf, tenantId),
    database.prepare("INSERT INTO alerts(id,kind,product_id,store_id,status,created_at,tenant_id) VALUES(?,?,?,?,?,?,?)").bind("A-REAL-WRITE", "reorder-point-breach", productId, storeId, "未対応", `${asOf}T00:00:00.000Z`, tenantId),
  ]);
  await seedFictionalTrendFixture(database, "漫画");
  const deps = new D1Deps(database, tenantId);
  await deps.stock.upsert({ storeId, productId, onHand: 5, inTransit: 0, onOrder: 0, asOf });
  await deps.stock.upsert({ storeId, productId: noSalesProductId, onHand: 5, inTransit: 0, onOrder: 0, asOf });
};

const writeSales = async (sales: readonly [string, number, number | null][]) => {
  const deps = new D1Deps(database, tenantId);
  for (const [soldOn, quantity, amount] of sales) await deps.sales.upsert({ storeId, productId, soldOn, quantity, amount });
};

const responseValues = async () => {
  const deps = createDeps({ DB: database, ASSETS: { fetch: async () => new Response() } }, tenantId);
  const alerts = await (await handleApi(request(`/api/alerts?storeId=${storeId}&asOf=${asOf}`), deps, undefined, true, false, true)).json();
  const products = await (await handleApi(request(`/api/products?asOf=${asOf}`), deps, undefined, true, false, true)).json();
  return JSON.parse(JSON.stringify({ alerts, products }, (key, value: unknown) => key === "id" ? "NORMALIZED_ID" : key === "createdAt" ? "NORMALIZED_TIMESTAMP" : value)) as unknown;
};

describe("forecast reads after real sales writes", () => {
  beforeAll(async () => {
    vi.setSystemTime(new Date(`${asOf}T12:00:00.000Z`));
    await applyMigrations();
    await seedBase();
    await writeSales([
      ["2025-12-22", 1, 100],
      ["2025-12-28", 2, 160],
      ["2026-01-05", 3, 240],
      ["2026-01-31", 4, 400],
      ["2026-02-01", 5, 500],
      ["2026-02-27", 6, 420],
      ["2026-02-28", 7, 490],
      ["2026-03-01", 8, 800],
      ["2026-04-25", 9, null],
      ["2026-05-22", 10, 1000],
      ["2026-05-23", 0, 0],
      ["2026-06-20", 11, 770],
      ["2026-10-26", 12, 1200],
      ["2026-10-27", 16, 800],
      ["2026-11-23", 13, 1300],
      ["2026-11-24", 15, 1800],
      ["2026-12-20", 14, 1400],
      ["2026-12-22", 99, 9900],
    ]);
    const summaryRows = await database.prepare("SELECT COUNT(*) AS count FROM sales_product_year_summary WHERE tenant_id=? AND product_id=?").bind(tenantId, productId).first<{ count: number }>();
    expect(summaryRows?.count).toBeGreaterThan(0);
  });

  it("pins alerts and products values for boundary, priced, unpriced, zero, and future rows", async () => {
    await expect(await responseValues()).toMatchFileSnapshot("forecastOneYearWindow.real-write.fixture.json");
  });

  it("keeps the serialized alerts D1 result within ten percent as days are added", async () => {
    const stats = () => ({ serializedResultBytes: 0 });
    const counted = (current: { serializedResultBytes: number }) => {
      const wrap = (statement: D1PreparedStatement): D1PreparedStatement => ({
        native: statement,
        bind: (...args: unknown[]) => wrap(statement.bind(...args)),
        all: async <T>() => { const result = await statement.all<T>(); current.serializedResultBytes += JSON.stringify(result.results).length; return result; },
        first: async <T>() => { const result = await statement.all<T>(); current.serializedResultBytes += JSON.stringify(result.results).length; return result.results[0] as T ?? null; },
        run: async () => statement.run(),
        raw: async <T>(...args: [{ columnNames: true }] | [{ columnNames?: false }] | []) => { void args; const result = await statement.all<T>(); current.serializedResultBytes += JSON.stringify(result.results).length; return result.results.map((row) => Object.values(row as Record<string, unknown>)); },
      } as D1PreparedStatement);
      return { ...database, prepare: (sql: string) => wrap(database.prepare(sql)) } as D1Database;
    };
    const invoke = async (db: D1Database) => {
      const response = await handleApi(request("/api/alerts"), createDeps({ DB: db, ASSETS: { fetch: async () => new Response() } }, tenantId), undefined, true, false, true);
      expect(response.status).toBe(200);
    };
    const baselineWeeks = Array.from({ length: 52 }, (_, week) => {
      const soldOn = new Date(Date.parse("2025-12-22T00:00:00Z") + week * 7 * 86400000).toISOString().slice(0, 10);
      return [soldOn, 1, 100] as [string, number, number];
    });
    await writeSales(baselineWeeks);
    const before = stats();
    await invoke(counted(before));
    const rows = Array.from({ length: 52 * 6 }, (_, index) => {
      const week = Math.floor(index / 6);
      const day = index % 6 + 1;
      const soldOn = new Date(Date.parse("2025-12-22T00:00:00Z") + (week * 7 + day) * 86400000).toISOString().slice(0, 10);
      return [soldOn, day + 1, (day + 1) * 100] as [string, number, number];
    });
    await writeSales(rows);
    const after = stats();
    await invoke(counted(after));
    expect(after.serializedResultBytes).toBeLessThanOrEqual(Math.ceil(before.serializedResultBytes * 1.1));
  });
});
