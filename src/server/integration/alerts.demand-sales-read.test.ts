import { env } from "cloudflare:test";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { createDeps } from "../composition";
import { handleApi } from "../adapter/http/router";

type ReadResult<T> = { results: T[]; meta?: { rows_read?: number } };
type ReadStats = { serializedResultBytes: number };
type ImportMetaGlob = (pattern: string, options: { query: string; import: "default"; eager: true }) => Record<string, string>;
declare global { interface ImportMeta { glob: ImportMetaGlob } }

const migrations = import.meta.glob("../../../migrations/*.sql", { query: "?raw", import: "default", eager: true });
const database = env.DB;
const tenantId = "T-DEMAND-SALES-READ";
const storeIds = ["S-DEMAND-SALES-READ-1", "S-DEMAND-SALES-READ-2"];
const productIds = ["P-DEMAND-SALES-READ-1", "P-DEMAND-SALES-READ-2", "P-DEMAND-SALES-READ-3"];
const asOf = "2026-12-21";
const request = (path: string) => new Request(`https://test.local${path}`);

const applyMigrations = async () => {
  for (const sql of Object.entries(migrations).sort(([left], [right]) => left.localeCompare(right)).map(([, value]) => value)) {
    const statements = sql.split(";").map((value) => value.trim()).filter(Boolean);
    for (let index = 0; index < statements.length; index += 50)
      await database.batch(statements.slice(index, index + 50).map((statement) => database.prepare(statement)));
  }
};

const countedDatabase = (database: D1Database, stats: ReadStats): D1Database => {
  const countedStatement = (statement: D1PreparedStatement, sql: string): D1PreparedStatement => {
    const all = async <T>() => {
      const result = await statement.all<T>() as ReadResult<T>;
      stats.serializedResultBytes += JSON.stringify(result.results).length;
      void sql;
      return result;
    };
    return {
      native: statement,
      bind: (...args: unknown[]) => countedStatement(statement.bind(...args), sql),
      all,
      first: async <T>(...args: [string] | []) => { void args; return (await all<T>()).results[0] ?? null; },
      run: async () => statement.run(),
      raw: async <T>(...args: [{ columnNames: true }] | [{ columnNames?: false }] | []) => { void args; return (await all<T>()).results.map((row: T) => Object.values(row as Record<string, unknown>)); },
    } as D1PreparedStatement;
  };
  return { ...database, prepare: (sql: string) => countedStatement(database.prepare(sql), sql), batch: (statements: D1PreparedStatement[]) => database.batch(statements.map((statement) => (statement as unknown as { native?: D1PreparedStatement }).native ?? statement)) } as D1Database;
};

const seedBase = async () => {
  await database.batch([
    database.prepare("DELETE FROM sales_daily WHERE tenant_id=?").bind(tenantId),
    database.prepare("DELETE FROM sales_daily_weekday WHERE tenant_id=?").bind(tenantId),
    database.prepare("DELETE FROM stock_snapshots WHERE tenant_id=?").bind(tenantId),
    database.prepare("DELETE FROM products WHERE tenant_id=?").bind(tenantId),
    database.prepare("DELETE FROM stores WHERE tenant_id=?").bind(tenantId),
    database.prepare("DELETE FROM tenants WHERE id=?").bind(tenantId),
  ]);
  await database.prepare("INSERT INTO tenants(id,name,created_at) VALUES(?,?,?)").bind(tenantId, tenantId, asOf).run();
  for (const [productIndex, productId] of productIds.entries())
    await database.prepare("INSERT INTO products(id,name,code,jan,department,condition,price,lead_time_days,safety_stock,target_stock,tenant_id) VALUES(?,?,?,?,?,?,?,?,?,?,?)").bind(productId, productId, `C-${productIndex}`, `490000000${productIndex}`, "book", "new", 100, 7, 2, 10, tenantId).run();
  for (const storeId of storeIds) {
    await database.prepare("INSERT INTO stores(id,name,tenant_id) VALUES(?,?,?)").bind(storeId, storeId, tenantId).run();
    for (const productId of productIds)
      await database.prepare("INSERT INTO stock_snapshots(store_id,product_id,on_hand,in_transit,on_order,as_of,tenant_id) VALUES(?,?,?,?,?,?,?)").bind(storeId, productId, 10, 0, 0, asOf, tenantId).run();
  }
};

const weeklyDates = () => Array.from({ length: 52 }, (_, index) => new Date(Date.parse("2025-12-22T00:00:00Z") + index * 7 * 86400000).toISOString().slice(0, 10));
const seedWeeklySales = async (dayIndexes: readonly number[]) => {
  const statements: D1PreparedStatement[] = [];
  for (const storeId of storeIds)
    for (const productId of productIds)
      for (const [weekIndex, monday] of weeklyDates().entries())
        for (const dayIndex of dayIndexes) {
          const soldOn = new Date(Date.parse(`${monday}T00:00:00Z`) + dayIndex * 86400000).toISOString().slice(0, 10);
          statements.push(database.prepare("INSERT INTO sales_daily(store_id,product_id,sold_on,quantity,amount,tenant_id) VALUES(?,?,?,?,?,?)").bind(storeId, productId, soldOn, weekIndex + 1, (weekIndex + 1) * 100, tenantId));
        }
  for (let index = 0; index < statements.length; index += 50) await database.batch(statements.slice(index, index + 50));
};

describe("GET /api/alerts demand sales D1 result size", () => {
  beforeAll(async () => { await applyMigrations(); await seedBase(); await seedWeeklySales([0]); });

  const invoke = async (stats: ReadStats) => {
    vi.setSystemTime(new Date(`${asOf}T12:00:00.000Z`));
    const response = await handleApi(request("/api/alerts"), createDeps({ DB: countedDatabase(database, stats), ASSETS: { fetch: async () => new Response() } }, tenantId), undefined, true, false, true);
    expect(response.status).toBe(200);
  };

  it("keeps serialized D1 query results within 10% when daily rows are added to the same 52 weeks", async () => {
    const weekly = { serializedResultBytes: 0 };
    await invoke(weekly);
    await seedWeeklySales([1, 2, 3, 4, 5, 6]);
    const daily = { serializedResultBytes: 0 };
    await invoke(daily);
    console.log(`SERIALIZED_RESULT_BYTES endpoint=GET /api/alerts weekly=${weekly.serializedResultBytes} daily=${daily.serializedResultBytes}`);
    expect(daily.serializedResultBytes).toBeLessThanOrEqual(Math.ceil(weekly.serializedResultBytes * 1.1));
  });
});
