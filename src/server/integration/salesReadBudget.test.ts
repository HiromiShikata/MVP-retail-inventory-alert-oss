import { env } from "cloudflare:test";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { buildUserUpsertSql } from "../../../scripts/user-upsert";
import { hashPassword } from "../domain/passwordHash";
import { createDeps } from "../composition";
import { handleApi } from "../adapter/http/router";
import worker from "../../worker/index";

type ReadResult<T> = { results: T[]; meta?: { rows_read?: number } };
type ReadStats = { rowsRead: number; sql: string[] };
type ImportMetaGlob = (pattern: string, options: { query: string; import: "default"; eager: true }) => Record<string, string>;
declare global { interface ImportMeta { glob: ImportMetaGlob } }

const migrations = import.meta.glob("../../../migrations/*.sql", { query: "?raw", import: "default", eager: true });
const migration0015 = migrations["../../../migrations/0015_sales_read_model.sql"] ?? "";
const migration0016 = migrations["../../../migrations/0016_purchase_costs.sql"] ?? "";
const tenantId = "T-SAMPLE";
const request = (path: string, init?: RequestInit) => new Request(`https://test.local${path}`, init);
const apiPaths = [
  "/api/alerts/summary",
  "/api/alerts",
  "/api/products",
  "/api/products/P-001",
  "/api/stores",
  "/api/stores/S-001",
  "/api/orders",
  "/api/orders/O-001",
  "/api/vouchers",
  "/api/vouchers/V-001",
  "/api/overview",
] as const;
const baselineMaximumRowsRead = {
  "/api/alerts/summary": 3324,
  "/api/alerts": 3410,
  "/api/products": 3411,
  "/api/products/P-001": 3522,
  "/api/stores": 3505,
  "/api/stores/S-001": 3505,
  "/api/orders": 8,
  "/api/orders/O-001": 3,
  "/api/vouchers": 41,
  "/api/vouchers/V-001": 3,
  "/api/overview": 3663,
} as const;

const applyMigrations = async (database: D1Database) => {
  for (const sql of Object.entries(migrations).sort(([left], [right]) => left.localeCompare(right)).map(([, value]) => value)) {
    const statements = sql.split(";").map((value) => value.trim()).filter(Boolean);
    for (let index = 0; index < statements.length; index += 50)
      await database.batch(statements.slice(index, index + 50).map((statement) => database.prepare(statement)));
  }
};
const applyMigration = async (database: D1Database, sql: string) => {
  const statements = sql.split(";").map((value) => value.trim()).filter(Boolean);
  for (let index = 0; index < statements.length; index += 50)
    await database.batch(statements.slice(index, index + 50).map((statement) => database.prepare(statement)));
};

const countedDatabase = (database: D1Database, stats: ReadStats): D1Database => {
  const countedStatement = (statement: D1PreparedStatement, sql: string): D1PreparedStatement => {
    const all = async <T>() => {
      const result = await statement.all<T>() as ReadResult<T>;
      stats.sql.push(sql);
      stats.rowsRead += Number(result.meta?.rows_read ?? 0);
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

describe("sales read budgets", () => {
  const database = env.DB;
  let cookie = "";
  let tenantAdminCookie = "";
  let singleStoreCookie = "";

  beforeAll(async () => {
    await applyMigrations(database);
    await database.prepare(buildUserUpsertSql("sales-read-budget-user", "Sales read budget", await hashPassword("sales-read-budget-password"), "scoped-admin", tenantId, ["OU-S-001"])).run();
    await database.prepare(buildUserUpsertSql("weekly-sales-tenant-admin", "Weekly sales tenant admin", await hashPassword("weekly-sales-tenant-admin-password"), "owner", tenantId, ["OU-T-SAMPLE"])).run();
    await database.prepare(buildUserUpsertSql("weekly-sales-single-store", "Weekly sales single store", await hashPassword("weekly-sales-single-store-password"), "scoped-admin", tenantId, ["OU-S-001"])).run();
    const allowLogin = { limit: async () => ({ success: true }) };
    const testEnv = { ...env, DB: database, ASSETS: { fetch: async () => new Response() }, LOGIN_IP_USER_LIMITER: allowLogin, LOGIN_IP_LIMITER: allowLogin };
    const login = await worker.fetch(request("/api/auth/login", { method: "POST", body: JSON.stringify({ userId: "sales-read-budget-user", password: "sales-read-budget-password" }), headers: { "content-type": "application/json" } }), testEnv);
    cookie = login.headers.get("set-cookie")!.split(";")[0];
    const loginAs = async (userId: string, password: string) => {
      const response = await worker.fetch(request("/api/auth/login", { method: "POST", body: JSON.stringify({ userId, password }), headers: { "content-type": "application/json" } }), testEnv);
      return response.headers.get("set-cookie")!.split(";")[0];
    };
    tenantAdminCookie = await loginAs("weekly-sales-tenant-admin", "weekly-sales-tenant-admin-password");
    singleStoreCookie = await loginAs("weekly-sales-single-store", "weekly-sales-single-store-password");
  });

  const invoke = async (path: string, stats: ReadStats) => {
    vi.setSystemTime(new Date("2026-12-21T12:00:00.000Z"));
    const counted = countedDatabase(database, stats);
    if (path === "/api/overview") {
      const response = await worker.fetch(request(path, { headers: { cookie } }), { ...env, DB: counted, DEMAND_FORECAST_ENABLED: "false", ASSETS: { fetch: async () => new Response() } });
      expect(response.status).toBe(200);
      return response;
    }
    const response = await handleApi(request(path), createDeps({ ...env, DB: counted, DEMAND_FORECAST_ENABLED: "false", ASSETS: { fetch: async () => new Response() } }, tenantId));
    expect(response.status).toBe(200);
    return response;
  };

  it("keeps every sales, stock, product, store, order, voucher, and alert GET within the parent row budget", async () => {
    const violations: string[] = [];
    for (const path of apiPaths) {
      const stats: ReadStats = { rowsRead: 0, sql: [] };
      await invoke(path, stats);
      console.log(`ROWS_READ endpoint=GET ${path} rows=${stats.rowsRead}`);
      if (stats.rowsRead > baselineMaximumRowsRead[path]) violations.push(`${path}: ${stats.rowsRead} > ${baselineMaximumRowsRead[path]}`);
    }
    expect(violations).toEqual([]);
  });

  const productDetailRowBound = async (productId: string) => {
    const windowEnd = "2026-12-22";
    const windowStart = new Date(Date.parse(`${windowEnd}T00:00:00Z`) - 84 * 86400000).toISOString().slice(0, 10);
    const count = async (sql: string, ...values: unknown[]) => (await database.prepare(sql).bind(...values).first<{ count: number }>())?.count ?? 0;
    const weeklyRows = await count("SELECT COUNT(*) AS count FROM sales_daily_weekday WHERE tenant_id=? AND product_id=? AND sold_on>=? AND sold_on<?", tenantId, productId, windowStart, windowEnd);
    const storeMonthRows = await count("SELECT COUNT(*) AS count FROM (SELECT DISTINCT store_id, substr(sold_on, 1, 4) FROM sales_daily_weekday WHERE tenant_id=? AND product_id=?)", tenantId, productId);
    const productLookupRows = await count("SELECT COUNT(*) AS count FROM products WHERE tenant_id=? AND id=?", tenantId, productId);
    const storeLookupRows = await count("SELECT COUNT(*) AS count FROM stores WHERE tenant_id=?", tenantId);
    return weeklyRows + storeMonthRows + productLookupRows + storeLookupRows;
  };

  it("reads at most the weekly rows, store-month rows, and product and store lookup rows for product detail", async () => {
    const stats: ReadStats = { rowsRead: 0, sql: [] };
    await invoke("/api/products/P-001", stats);
    console.log(`ROWS_READ endpoint=GET /api/products/P-001 bound=${await productDetailRowBound("P-001")} rows=${stats.rowsRead}`);
    expect(stats.rowsRead).toBeLessThanOrEqual(await productDetailRowBound("P-001"));
    const plan = await database.prepare("EXPLAIN QUERY PLAN SELECT store_id storeId,product_id productId,sold_on soldOn,quantity FROM sales_daily_weekday WHERE tenant_id=? AND product_id=? AND sold_on>=? AND sold_on<? ORDER BY sold_on").bind(tenantId, "P-001", "2026-09-29", "2026-12-22").all<{ detail: string }>();
    expect(plan.results.some((row: { detail: string }) => /SEARCH.*sales_daily_weekday/i.test(row.detail))).toBe(true);
    expect(plan.results.some((row: { detail: string }) => /SCAN\s+sales_daily_weekday/i.test(row.detail))).toBe(false);
  });

  it("does not increase any request's rows read by more than the aggregate rows added when daily sales rows grow", async () => {
    const small = new Map<string, number>();
    for (const path of apiPaths) {
      const stats: ReadStats = { rowsRead: 0, sql: [] };
      await invoke(path, stats);
      console.log(`ROWS_READ seed=small endpoint=GET ${path} rows=${stats.rowsRead}`);
      small.set(path, stats.rowsRead);
    }
    const aggregateRows = async () => (await database.prepare("SELECT COUNT(*) AS count FROM sales_product_year WHERE tenant_id=?").bind(tenantId).first<{ count: number }>())?.count ?? 0;
    const aggregateBefore = await aggregateRows();
    await database.prepare(`WITH RECURSIVE days(d) AS (SELECT 0 UNION ALL SELECT d + 1 FROM days WHERE d < 30)
      INSERT INTO sales_daily (store_id, product_id, sold_on, quantity, tenant_id)
      SELECT pairs.store_id, pairs.product_id, date('2027-01-01', '+' || days.d || ' day'), 1, pairs.tenant_id
      FROM (SELECT DISTINCT store_id, product_id, tenant_id FROM sales_daily WHERE tenant_id = ?) AS pairs CROSS JOIN days`).bind(tenantId).run();
    const products = (await database.prepare("SELECT DISTINCT product_id AS productId FROM sales_daily WHERE tenant_id=? AND sold_on >= '2027-01-01'").bind(tenantId).all<{ productId: string }>()).results;
    for (const { productId } of products)
      await database.batch([
        database.prepare("DELETE FROM sales_product_year WHERE product_id=? AND tenant_id=? AND year=?").bind(productId, tenantId, "2027"),
        database.prepare("INSERT INTO sales_product_year SELECT product_id,substr(sold_on,1,4),tenant_id,SUM(quantity),json_group_array(json_object('storeId',store_id,'productId',product_id,'soldOn',sold_on,'quantity',quantity)) FROM sales_daily WHERE product_id=? AND tenant_id=? AND substr(sold_on,1,4)=? GROUP BY product_id,substr(sold_on,1,4),tenant_id").bind(productId, tenantId, "2027"),
      ]);
    await applyMigration(database, migration0015);
    await applyMigration(database, migration0016);
    const addedAggregateRows = (await aggregateRows()) - aggregateBefore;
    const violations: string[] = [];
    for (const path of apiPaths) {
      const stats: ReadStats = { rowsRead: 0, sql: [] };
      await invoke(path, stats);
      console.log(`ROWS_READ seed=grown endpoint=GET ${path} rows=${stats.rowsRead}`);
      if (path === "/api/products/P-001") {
        const bound = await productDetailRowBound("P-001");
        if (stats.rowsRead > bound) violations.push(`${path}: ${stats.rowsRead} > ${bound}`);
        continue;
      }
      if (stats.rowsRead > (small.get(path) ?? 0) + addedAggregateRows) violations.push(`${path}: ${stats.rowsRead} > ${small.get(path)} + ${addedAggregateRows}`);
    }
    expect(addedAggregateRows).toBeGreaterThan(0);
    expect(violations).toEqual([]);
  });

  const seedP001WeeklySales = async () => {
    await database.batch([
      database.prepare("DELETE FROM sales_daily WHERE tenant_id=? AND product_id=?").bind(tenantId, "P-001"),
      database.prepare("DELETE FROM sales_product_year WHERE tenant_id=? AND product_id=?").bind(tenantId, "P-001"),
    ]);
    const seededSales = [
      ["S-001", "2026-09-29", 2], ["S-001", "2026-10-06", 3], ["S-001", "2026-10-20", 5],
      ["S-001", "2026-11-03", 7], ["S-001", "2026-11-17", 11], ["S-001", "2026-12-01", 13], ["S-001", "2026-12-15", 17],
      ["S-002", "2026-09-30", 1], ["S-002", "2026-10-12", 4], ["S-002", "2026-10-20", 6],
      ["S-002", "2026-11-10", 8], ["S-002", "2026-11-24", 10], ["S-002", "2026-12-08", 12], ["S-002", "2026-12-21", 14],
    ] as const;
    for (const [storeId, soldOn, quantity] of seededSales)
      await database.prepare("INSERT INTO sales_daily (store_id,product_id,sold_on,quantity,tenant_id) VALUES (?,?,?,?,?)").bind(storeId, "P-001", soldOn, quantity, tenantId).run();
    await database.prepare("INSERT INTO sales_product_year SELECT product_id,substr(sold_on,1,4),tenant_id,SUM(quantity),json_group_array(json_object('storeId',store_id,'productId',product_id,'soldOn',sold_on,'quantity',quantity) ORDER BY rowid) FROM sales_daily WHERE product_id=? AND tenant_id=? AND substr(sold_on,1,4)=? GROUP BY product_id,substr(sold_on,1,4),tenant_id").bind("P-001", tenantId, "2026").run();
    await applyMigration(database, migration0015);
    await applyMigration(database, migration0016);
  };

  it("returns tenant-scoped weekly sales in UTC buckets ending today for each user's visible stores", async () => {
    await seedP001WeeklySales();

    const cases = [
      { name: "tenant-admin sees both stores", cookie: tenantAdminCookie, expected: [3, 3, 4, 11, 0, 7, 8, 11, 10, 13, 12, 31] },
      { name: "single-store user sees only S-001", cookie: singleStoreCookie, expected: [2, 3, 0, 5, 0, 7, 0, 11, 0, 13, 0, 17] },
    ];
    for (const { cookie: sessionCookie, expected } of cases) {
      vi.setSystemTime(new Date("2026-12-21T12:00:00.000Z"));
      const response = await worker.fetch(request("/api/products/P-001", { headers: { cookie: sessionCookie } }), { ...env, DB: database, DEMAND_FORECAST_ENABLED: "false", ASSETS: { fetch: async () => new Response() } });
      expect(response.status).toBe(200);
      expect((await response.json()).weeklySales).toEqual(expected);
    }
  });

  it("returns the weekly buckets excluding the as-of day when the demand forecast flag is on", async () => {
    await seedP001WeeklySales();
    const cases = [
      { cookie: tenantAdminCookie, expected: [3, 3, 4, 11, 0, 7, 8, 11, 10, 13, 12, 17] },
      { cookie: singleStoreCookie, expected: [2, 3, 0, 5, 0, 7, 0, 11, 0, 13, 0, 17] },
    ];
    for (const { cookie: sessionCookie, expected } of cases) {
      vi.setSystemTime(new Date("2026-12-21T12:00:00.000Z"));
      const response = await worker.fetch(request("/api/products/P-001", { headers: { cookie: sessionCookie } }), { ...env, DB: database, DEMAND_FORECAST_ENABLED: "true", ASSETS: { fetch: async () => new Response() } });
      expect(response.status).toBe(200);
      expect((await response.json()).weeklySales).toEqual(expected);
    }
  });
});
