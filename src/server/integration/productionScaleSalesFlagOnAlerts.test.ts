import { env } from "cloudflare:test";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { buildUserUpsertSql } from "../../../scripts/user-upsert";
import { hashPassword } from "../domain/passwordHash";
import worker from "../../worker/index";

const migrations = import.meta.glob("../../../migrations/*.sql", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const migration0015Files = import.meta.glob("../../../migrations/0015_sales_read_model.sql", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const migration0015 = migration0015Files["../../../migrations/0015_sales_read_model.sql"] ?? "";
const tenantId = "T-SAMPLE";
const productCount = 48;
const dayCount = 274;
const expectedSalesRowCount = productCount * 7 * dayCount;
const request = (path: string, init?: RequestInit) => new Request(`https://test.local${path}`, init);

const applyMigrations = async (database: D1Database) => {
  for (const sql of Object.entries(migrations).sort(([left], [right]) => left.localeCompare(right)).map(([, value]) => value)) {
    const statements = sql.split(";").map((value) => value.trim()).filter(Boolean);
    for (let index = 0; index < statements.length; index += 50) {
      await database.batch(statements.slice(index, index + 50).map((statement) => database.prepare(statement)));
    }
  }
};

type TransferMeasurement = {
  totalCharacters: number;
};

type PreparedStatementMethods = {
  all: (...parameters: unknown[]) => Promise<{ results: unknown[] }>;
  bind: (...parameters: unknown[]) => D1PreparedStatement;
  first: (...parameters: unknown[]) => Promise<unknown>;
  raw: (...parameters: unknown[]) => Promise<unknown[][]>;
};

const measureRows = (measurement: TransferMeasurement, rows: unknown[]) => {
  measurement.totalCharacters += rows.reduce<number>((total, row) => total + (JSON.stringify(row)?.length ?? 0), 0);
};

const createMeasuredDatabase = (database: D1Database, measurement: TransferMeasurement): D1Database => {
  const preparedTargets = new WeakMap<object, D1PreparedStatement>();

  const wrapPrepared = (prepared: D1PreparedStatement): D1PreparedStatement => {
    const wrapped = new Proxy(prepared, {
      get(target, property, receiver) {
        const value = Reflect.get(target, property, receiver);
        const preparedWithRows = target as unknown as PreparedStatementMethods;
        if (property === "bind") {
          return (...parameters: unknown[]) => wrapPrepared(preparedWithRows.bind(...parameters));
        }
        if (property === "all") {
          return async (...parameters: unknown[]) => {
            const result = await preparedWithRows.all(...parameters);
            measureRows(measurement, result.results);
            return result;
          };
        }
        if (property === "first") {
          return async (...parameters: unknown[]) => {
            const result = await preparedWithRows.first(...parameters);
            if (result !== null) {
              measureRows(measurement, [result]);
            }
            return result;
          };
        }
        if (property === "raw") {
          return async (...parameters: unknown[]) => {
            const result = await preparedWithRows.raw(...parameters);
            measureRows(measurement, result);
            return result;
          };
        }
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    preparedTargets.set(wrapped, prepared);
    return wrapped;
  };

  return new Proxy(database, {
    get(target, property, receiver) {
      if (property === "prepare") {
        return (query: string) => wrapPrepared(target.prepare(query));
      }
      if (property === "batch") {
        return async (statements: D1PreparedStatement[]) => {
          const result = await target.batch(statements.map((statement) => preparedTargets.get(statement) ?? statement)) as Array<{ results?: unknown[] }>;
          result.forEach((entry) => measureRows(measurement, entry.results ?? []));
          return result;
        };
      }
      const value = Reflect.get(target, property, receiver);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
};

describe("production-scale sales transfer with the demand forecast flag on", () => {
  const database = env.DB;
  let cookie = "";

  beforeAll(async () => {
    await applyMigrations(database);
    for (let index = 1; index <= productCount; index++) {
      const id = `P-PERF-${String(index).padStart(2, "0")}`;
      await database.prepare("INSERT INTO products(id,name,code,jan,department,condition,price,lead_time_days,safety_stock,target_stock,tenant_id) VALUES(?,?,?,?,?,?,?,?,?,?,?)").bind(id, `Performance ${index}`, id, id, "book", "new", 100, 7, 1, 5, tenantId).run();
      await database.prepare("INSERT INTO stock_snapshots (store_id,product_id,on_hand,in_transit,on_order,as_of,tenant_id) SELECT id,?,3,0,0,'2026-12-22',? FROM stores").bind(id, tenantId).run();
    }
    await database.prepare(`WITH RECURSIVE day(n) AS (SELECT 0 UNION ALL SELECT n+1 FROM day WHERE n<${dayCount - 1}),
      prod(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM prod WHERE i<${productCount})
      INSERT INTO sales_daily_weekday (store_id, product_id, sold_on, quantity, tenant_id)
      SELECT s.id, 'P-PERF-' || printf('%02d', prod.i), date('2026-03-24', '+' || day.n || ' days'), (day.n + prod.i) % 3 + 1, '${tenantId}'
      FROM prod CROSS JOIN day CROSS JOIN stores s`).run();
    const salesRows = await database.prepare("SELECT COUNT(*) AS count FROM sales_daily_weekday WHERE tenant_id=? AND product_id LIKE 'P-PERF-%'").bind(tenantId).first<{ count: number }>();
    expect(salesRows?.count).toBe(expectedSalesRowCount);
    await database.prepare("DELETE FROM sales_product_year WHERE tenant_id=? AND product_id LIKE 'P-PERF-%'").bind(tenantId).run();
    await database.prepare("INSERT INTO sales_product_year SELECT product_id,substr(sold_on,1,4),tenant_id,SUM(quantity),json_group_array(json_object('storeId',store_id,'productId',product_id,'soldOn',sold_on,'quantity',quantity) ORDER BY rowid) FROM sales_daily_weekday WHERE product_id LIKE 'P-PERF-%' AND tenant_id=? AND substr(sold_on,1,4)='2026' GROUP BY product_id,substr(sold_on,1,4),tenant_id").bind(tenantId).run();
    const migrationStatements = migration0015.split(";").map((value) => value.trim()).filter(Boolean);
    for (let index = 0; index < migrationStatements.length; index += 50)
      await database.batch(migrationStatements.slice(index, index + 50).map((statement) => database.prepare(statement)));
    for (const name of ["0029_sales_month_days.sql", "0032_sales_product_year_weeks.sql"]) {
      const statements = (migrations[`../../../migrations/${name}`] ?? "").split(";").map((value) => value.trim()).filter(Boolean);
      for (let index = 0; index < statements.length; index += 50)
        await database.batch(statements.slice(index, index + 50).map((statement) => database.prepare(statement)));
    }
    const stores = (await database.prepare("SELECT id FROM stores WHERE tenant_id=? ORDER BY id").bind(tenantId).all<{ id: string }>()).results;
    expect(stores).toHaveLength(7);
    await database.prepare(buildUserUpsertSql("production-scale-sales-user", "Production scale sales", await hashPassword("production-scale-sales-password"), "scoped-admin", tenantId, stores.map((store: { id: string }) => store.id))).run();
    const login = await worker.fetch(request("/api/auth/login", { method: "POST", body: JSON.stringify({ userId: "production-scale-sales-user", password: "production-scale-sales-password" }), headers: { "content-type": "application/json" } }), { DB: database, ASSETS: { fetch: async () => new Response() }, LOGIN_IP_LIMITER: { limit: async () => ({ success: true }) }, LOGIN_IP_USER_LIMITER: { limit: async () => ({ success: true }) } });
    cookie = login.headers.get("set-cookie")!.split(";")[0];
  });

  it("keeps flag-on alerts reads within the production-scale sales transfer budget", async () => {
    vi.setSystemTime(new Date("2026-12-23T12:00:00.000Z"));
    const cases = [
      { path: "/api/alerts", budget: 1_000_000 },
    ];
    for (const { path, budget } of cases) {
      const measurement: TransferMeasurement = { totalCharacters: 0 };
      const startedAt = performance.now();
      const response = await worker.fetch(request(path, { headers: { cookie } }), { DB: createMeasuredDatabase(database, measurement), ASSETS: { fetch: async () => new Response() }, DEMAND_FORECAST_ENABLED: "true" });
      const elapsedMilliseconds = Math.round(performance.now() - startedAt);
      console.log(`${path} elapsed ${elapsedMilliseconds} milliseconds`);
      console.log(`${path} transferred ${measurement.totalCharacters} characters`);
      expect(response.status, path).toBe(200);
      expect(elapsedMilliseconds, path).toBeLessThanOrEqual(2_000);
      expect(measurement.totalCharacters, path).toBeLessThanOrEqual(budget);
    }
    vi.useRealTimers();
  });
});
