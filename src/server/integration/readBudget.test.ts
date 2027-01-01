import { env } from "cloudflare:test";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { buildUserUpsertSql } from "../../../scripts/user-upsert";
import { hashPassword } from "../domain/passwordHash";
import worker from "../../worker/index";

type ImportMetaGlob = (pattern: string, options: { query: string; import: "default"; eager: true }) => Record<string, string>;
declare global { interface ImportMeta { glob: ImportMetaGlob } }
type ReadResult<T> = { results: T[]; meta?: { rows_read?: number } };
const migrations = import.meta.glob("../../../migrations/*.sql", { query: "?raw", import: "default", eager: true });
const salesReadModelMigrations = ["0015_sales_read_model.sql", "0029_sales_month_days.sql", "0032_sales_product_year_weeks.sql"].map((name) => migrations[`../../../migrations/${name}`] ?? "");
const tenantId = "T-SAMPLE";
const request = (path: string, init?: RequestInit) => new Request(`https://test.local${path}`, init);

const applyMigrations = async (database: D1Database) => {
  for (const sql of Object.entries(migrations).sort(([left], [right]) => left.localeCompare(right)).map(([, value]) => value)) {
    const statements = sql.split(";").map(value => value.trim()).filter(Boolean);
    for (let index = 0; index < statements.length; index += 50) {
      await database.batch(statements.slice(index, index + 50).map(statement => database.prepare(statement)));
    }
  }
};

const rebuildSalesReadModels = async (database: D1Database, productIds: string[]) => {
  for (const productId of productIds) {
    await database.prepare("DELETE FROM sales_product_year WHERE tenant_id=? AND product_id=?").bind(tenantId, productId).run();
    await database.prepare("INSERT INTO sales_product_year SELECT product_id,substr(sold_on,1,4),tenant_id,SUM(quantity),json_group_array(json_object('storeId',store_id,'productId',product_id,'soldOn',sold_on,'quantity',quantity) ORDER BY rowid) FROM sales_daily_weekday WHERE tenant_id=? AND product_id=? GROUP BY product_id,substr(sold_on,1,4),tenant_id").bind(tenantId, productId).run();
  }
  for (const sql of salesReadModelMigrations) {
    const statements = sql.split(";").map(value => value.trim()).filter(Boolean);
    for (let index = 0; index < statements.length; index += 50)
      await database.batch(statements.slice(index, index + 50).map(statement => database.prepare(statement)));
  }
};

type ReadStats = { rowsRead: number; statements: number; selectStatements: number };
const countedDatabase = (database: D1Database, stats: ReadStats): D1Database => {
  const countedStatement = (statement: D1PreparedStatement, sql: string): D1PreparedStatement => {
    const all = async <T>() => {
      stats.statements++;
      if (/^\s*(SELECT|WITH)\b/i.test(sql)) stats.selectStatements++;
      const result = await statement.all<T>() as ReadResult<T>;
      stats.rowsRead += Number(result.meta?.rows_read ?? 0);
      return result;
    };
    return {
      native: statement,
      bind: (...args: unknown[]) => countedStatement(statement.bind(...args), sql),
      all,
      first: async <T>(...args: [string] | []) => { void args; return (await all<T>()).results[0] ?? null; },
      run: async () => { stats.statements++; const result = await statement.run() as ReadResult<Record<string, unknown>>; stats.rowsRead += Number(result.meta?.rows_read ?? 0); return result; },
      raw: async <T>(...args: [{ columnNames: true }] | [{ columnNames?: false }] | []) => { void args; return (await all<T>()).results.map((row: T) => Object.values(row as Record<string, unknown>)); },
    } as D1PreparedStatement;
  };
  return { ...database, prepare: (sql: string) => countedStatement(database.prepare(sql), sql), batch: (statements: D1PreparedStatement[]) => database.batch(statements.map((statement) => (statement as unknown as { native?: D1PreparedStatement }).native ?? statement)) } as D1Database;
};

const tableLists: Record<string, string[]> = {
  "GET /api/alerts/summary": ["products", "stock_snapshots", "sales_daily_weekday"],
  "GET /api/alerts": ["products", "stock_snapshots", "sales_daily_weekday", "alerts", "store_department_thresholds"],
  "GET /api/products": ["products", "stock_snapshots", "sales_daily_weekday"],
  "GET /api/products/{id}": ["products", "product_price_history", "stock_snapshots", "sales_daily_weekday"],
  "GET /api/products/{id}/net-trend": ["products", "net_trend_weekly", "net_trend_article", "net_trend_bluesky_weekly"],
  "GET /api/stores": ["stores", "store_departments", "products", "stock_snapshots", "sales_daily_weekday", "alerts", "store_department_thresholds"],
  "GET /api/stores/{id}": ["stores", "store_departments", "products", "stock_snapshots", "sales_daily_weekday", "alerts", "store_department_thresholds"],
  "GET /api/overview": ["org_units", "alerts", "products", "stock_snapshots", "sales_daily_weekday", "users", "sessions", "roles", "permissions", "role_permissions", "user_org_units"],
  "GET /api/orders": ["orders", "order_lines"],
  "GET /api/vouchers": ["vouchers", "voucher_lines"],
};

describe("D1 read budgets and response contracts", () => {
  const database = env.DB;
  const allowLogin = { limit: async () => ({ success: true }) };
  const workerEnv = { DB: database, ASSETS: { fetch: async () => new Response() }, DEMAND_FORECAST_ENABLED: "true", LOGIN_IP_USER_LIMITER: allowLogin, LOGIN_IP_LIMITER: allowLogin };
  let cookie = "";
  beforeAll(async () => {
    await applyMigrations(database);
    await database.prepare("INSERT INTO products(id,name,code,jan,department,condition,price,lead_time_days,safety_stock,target_stock,tenant_id) VALUES(?,?,?,?,?,?,?,?,?,?,?)").bind("P-NOSTOCK", "Sales without stock", "NOSTOCK", "NOSTOCK", "book", "new", 100, 10, 1, 2, tenantId).run();
    await database.prepare("INSERT INTO sales_daily(store_id,product_id,sold_on,quantity,tenant_id) VALUES(?,?,?,?,?)").bind("S-002", "P-NOSTOCK", "2026-12-17", 1, tenantId).run();
    await database.prepare("INSERT INTO sales_daily_weekday(store_id,product_id,sold_on,quantity,tenant_id) VALUES(?,?,?,?,?)").bind("S-002", "P-NOSTOCK", "2026-12-17", 1, tenantId).run();
    await rebuildSalesReadModels(database, ["P-NOSTOCK"]);
    await database.prepare(buildUserUpsertSql("read-budget-user", "Read budget", await hashPassword("read-budget-password"), "scoped-admin", tenantId, ["OU-S-001"])).run();
    const login = await worker.fetch(request("/api/auth/login", { method: "POST", body: JSON.stringify({ userId: "read-budget-user", password: "read-budget-password" }), headers: { "content-type": "application/json" } }), workerEnv);
    cookie = login.headers.get("set-cookie")!.split(";")[0];
  });

  const invoke = async (path: string, stats: ReadStats) => {
    vi.setSystemTime(new Date("2026-12-21T12:00:00.000Z"));
    const db = countedDatabase(database, stats);
    const init = path === "/api/overview" ? { headers: { cookie } } : undefined;
    const response = path === "/api/overview"
      ? await worker.fetch(request(path, init), { ...workerEnv, DB: db })
      : await (await import("../adapter/http/router")).handleApi(request(path), (await import("../composition")).createDeps({ ...workerEnv, DB: db }, tenantId), undefined, undefined, undefined, true);
    const body = await response.json();
    if (response.status !== 200) console.log(`DEBUG ${path}`, body);
    expect(response.status).toBe(200);
    return body;
  };
  const tableCount = async (table: string) => {
    const columns = await database.prepare(`PRAGMA table_info(${table})`).all<{ name: string }>();
    const hasTenantId = columns.results.some((column: { name: string }) => column.name === "tenant_id");
    const statement = hasTenantId ? database.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE tenant_id=?`).bind(tenantId) : database.prepare(`SELECT COUNT(*) AS n FROM ${table}`);
    return (await statement.first<{ n: number }>())?.n ?? 0;
  };

  it("keeps every endpoint within its derived-table row budget", async () => {
    const cases = ["/api/alerts/summary", "/api/alerts", "/api/products", "/api/products/P-001", "/api/products/P-001/net-trend", "/api/stores", "/api/stores/S-001", "/api/orders", "/api/vouchers"];
    const violations: string[] = [];
    for (const path of cases) {
      const stats: ReadStats = { rowsRead: 0, statements: 0, selectStatements: 0 };
      const body = await invoke(path, stats);
      if (path === "/api/products") {
        const products = body as Array<{ id: string; recent4WeeksSales?: number }>;
        expect(products.find((product) => product.id === "P-NOSTOCK")?.recent4WeeksSales ?? 0).toBeGreaterThan(0);
      }
      const key = `GET ${path.replace(/\?.*/, "").replace(/P-001/, "{id}").replace(/S-001/, "{id}")}`;
      const total = (await Promise.all(tableLists[key as keyof typeof tableLists].map(tableCount))).reduce((sum: number, count: number) => sum + count, 0);
      const budget = total * 1.5 + 10;
      console.log(`ROWS_READ endpoint=GET ${path} rows=${stats.rowsRead} budget=${budget} statements=${stats.statements}`);
      if (stats.rowsRead > budget) violations.push(`${path}: ${stats.rowsRead} > ${budget}`);
    }
    const stats: ReadStats = { rowsRead: 0, statements: 0, selectStatements: 0 };
    await invoke("/api/overview", stats);
    const total = (await Promise.all(tableLists["GET /api/overview"].map(tableCount))).reduce((sum: number, count: number) => sum + count, 0);
    const budget = total * 1.5 + 10;
    console.log(`ROWS_READ endpoint=GET /api/overview rows=${stats.rowsRead} budget=${budget} statements=${stats.statements}`);
    if (stats.rowsRead > budget) violations.push(`/api/overview: ${stats.rowsRead} > ${budget}`);
    expect(violations).toEqual([]);
  });

  it("does not add SELECT statements when the product set doubles", async () => {
    const paths = ["/api/alerts/summary", "/api/alerts", "/api/products", "/api/products/P-001", "/api/products/P-001/net-trend", "/api/stores", "/api/stores/S-001", "/api/orders", "/api/vouchers"];
    const counts = async () => Promise.all(paths.map(async path => { const stats: ReadStats = { rowsRead: 0, statements: 0, selectStatements: 0 }; await invoke(path, stats); return stats.selectStatements; }));
    const before = await counts();
    for (let index = 49; index <= 96; index++) {
      const id = `P-${index.toString().padStart(3, "0")}`;
      await database.prepare("INSERT INTO products(id,name,code,jan,department,condition,price,lead_time_days,safety_stock,target_stock,tenant_id) VALUES(?,?,?,?,?,?,?,?,?,?,?)").bind(id, `Copy ${id}`, id, id, "book", "new", 100, 10, 1, 2, tenantId).run();
      await database.prepare("INSERT INTO stock_snapshots VALUES(?,?,?,?,?,?,?)").bind("S-001", id, 1, 0, 0, "2026-12-17", tenantId).run();
      await database.prepare("INSERT INTO sales_daily(store_id,product_id,sold_on,quantity,tenant_id) VALUES(?,?,?,?,?)").bind("S-001", id, "2026-12-17", 1, tenantId).run();
      await database.prepare("INSERT INTO sales_daily_weekday(store_id,product_id,sold_on,quantity,tenant_id) VALUES(?,?,?,?,?)").bind("S-001", id, "2026-12-17", 1, tenantId).run();
      await database.prepare("INSERT INTO alerts VALUES(?,?,?,?,?,?,?)").bind(`A-${index}`, "reorder-point-breach", id, "S-001", "未対応", "2026-12-17", tenantId).run();
    }
    await rebuildSalesReadModels(database, Array.from({ length: 48 }, (_, offset) => `P-${(offset + 49).toString().padStart(3, "0")}`));
    const after = await counts();
    try { expect(after).toEqual(before); } finally {
      for (let index = 49; index <= 96; index++) {
        const id = `P-${index.toString().padStart(3, "0")}`;
        await database.prepare("DELETE FROM alerts WHERE id=?").bind(`A-${index}`).run();
        await database.prepare("DELETE FROM alerts WHERE product_id=?").bind(id).run();
        await database.prepare("DELETE FROM sales_daily WHERE product_id=?").bind(id).run();
        await database.prepare("DELETE FROM sales_daily_weekday WHERE product_id=?").bind(id).run();
        await database.prepare("DELETE FROM sales_product_year WHERE product_id=?").bind(id).run();
        await database.prepare("DELETE FROM sales_product_year_summary WHERE product_id=?").bind(id).run();
        await database.prepare("DELETE FROM sales_product_month_days WHERE product_id=?").bind(id).run();
        await database.prepare("DELETE FROM sales_product_year_weeks WHERE product_id=?").bind(id).run();
        await database.prepare("DELETE FROM stock_snapshots WHERE product_id=?").bind(id).run();
        await database.prepare("DELETE FROM products WHERE id=?").bind(id).run();
      }
      await database.prepare("DELETE FROM alerts WHERE id NOT GLOB 'A-[0-9][0-9][0-9]'").run();
    }
  });

  it("uses indexes for every application filter", async () => {
    const plans = [
      ["stock_snapshots", "SELECT * FROM stock_snapshots WHERE tenant_id=? AND product_id=?"],
      ["sales_daily_weekday", "SELECT * FROM sales_daily_weekday WHERE tenant_id=? AND product_id=?"],
      ["alerts", "SELECT * FROM alerts WHERE tenant_id=? AND store_id=?"],
      ["store_department_thresholds", "SELECT * FROM store_department_thresholds WHERE tenant_id=? AND store_id=?"],
      ["order_lines", "SELECT * FROM order_lines WHERE order_id=?"],
    ] as const;
    for (const [table, sql] of plans) {
      const args = table === "order_lines" ? ["O-001"] : [tenantId, table === "alerts" || table === "store_department_thresholds" ? "S-001" : "P-001"];
      const rows = await database.prepare(`EXPLAIN QUERY PLAN ${sql}`).bind(...args).all<{ detail: string }>();
      const text = rows.results.map((row: { detail: string }) => row.detail).join(" ");
      expect(text).toMatch(/SEARCH .* USING (COVERING )?INDEX/i);
      expect(text).not.toMatch(new RegExp(`SCAN ${table}\\b`, "i"));
    }
  });

});
