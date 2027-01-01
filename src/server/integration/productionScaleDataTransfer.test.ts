import { env } from "cloudflare:test";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { buildUserUpsertSql } from "../../../scripts/user-upsert";
import { hashPassword } from "../domain/passwordHash";
import worker from "../../worker/index";

const migrations = import.meta.glob("../../../migrations/*.sql", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const salesReadModelMigrations = ["0015_sales_read_model.sql", "0029_sales_month_days.sql", "0032_sales_product_year_weeks.sql"].map((name) => migrations[`../../../migrations/${name}`] ?? "");
const tenantId = "T-SAMPLE";
const scaleProductCount = 60;
const request = (path: string, init?: RequestInit) => new Request(`https://test.local${path}`, init);

const applyMigrations = async (database: D1Database) => {
  for (const sql of Object.entries(migrations).sort(([left], [right]) => left.localeCompare(right)).map(([, value]) => value)) {
    const statements = sql.split(";").map((value) => value.trim()).filter(Boolean);
    for (let index = 0; index < statements.length; index += 50) {
      await database.batch(statements.slice(index, index + 50).map((statement) => database.prepare(statement)));
    }
  }
};

const applySalesReadModelBackfills = async (database: D1Database) => {
  for (const sql of salesReadModelMigrations) {
    const statements = sql.split(";").map((value) => value.trim()).filter(Boolean);
    for (let index = 0; index < statements.length; index += 50)
      await database.batch(statements.slice(index, index + 50).map((statement) => database.prepare(statement)));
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
        return value;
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
      return Reflect.get(target, property, receiver);
    },
  });
};

describe("production-scale data transfer", () => {
  const database = env.DB;
  const allowLogin = { limit: async () => ({ success: true }) };
  const workerEnv = { DB: database, ASSETS: { fetch: async () => new Response() }, DEMAND_FORECAST_ENABLED: "true", LOGIN_IP_USER_LIMITER: allowLogin, LOGIN_IP_LIMITER: allowLogin };
  let cookie = "";

  beforeAll(async () => {
    await applyMigrations(database);
    for (let index = 1; index <= scaleProductCount; index++) {
      const id = `P-SCALE-${String(index).padStart(2, "0")}`;
      await database.prepare("INSERT INTO products(id,name,code,jan,department,condition,price,lead_time_days,safety_stock,target_stock,tenant_id) VALUES(?,?,?,?,?,?,?,?,?,?,?)").bind(id, `Scale ${index}`, id, id, "book", "new", 100, 7, 1, 5, tenantId).run();
      await database.prepare("INSERT INTO stock_snapshots (store_id,product_id,on_hand,in_transit,on_order,as_of,tenant_id) SELECT id,?,3,0,0,'2026-12-22',? FROM stores").bind(id, tenantId).run();
    }
    await database.prepare(`WITH RECURSIVE day(n) AS (SELECT 0 UNION ALL SELECT n+1 FROM day WHERE n<364),
      prod(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM prod WHERE i<${scaleProductCount})
      INSERT INTO sales_daily_weekday (store_id, product_id, sold_on, quantity, tenant_id)
      SELECT s.id, 'P-SCALE-' || printf('%02d', prod.i), date('2026-01-01', '+' || day.n || ' days'), (day.n + prod.i) % 3 + 1, '${tenantId}'
      FROM prod CROSS JOIN day CROSS JOIN stores s`).run();
    await database.prepare("DELETE FROM sales_product_year WHERE tenant_id=? AND year='2026' AND product_id LIKE 'P-SCALE-%'").bind(tenantId).run();
    await database.prepare("INSERT INTO sales_product_year SELECT product_id,substr(sold_on,1,4),tenant_id,SUM(quantity),json_group_array(json_object('storeId',store_id,'productId',product_id,'soldOn',sold_on,'quantity',quantity) ORDER BY rowid) FROM sales_daily_weekday WHERE product_id LIKE 'P-SCALE-%' AND tenant_id=? AND substr(sold_on,1,4)='2026' GROUP BY product_id,substr(sold_on,1,4),tenant_id").bind(tenantId).run();
    await applySalesReadModelBackfills(database);
    await database.prepare(buildUserUpsertSql("scale-transfer-user", "Scale transfer", await hashPassword("scale-transfer-password"), "scoped-admin", tenantId, ["OU-S-001"])).run();
    const login = await worker.fetch(request("/api/auth/login", { method: "POST", body: JSON.stringify({ userId: "scale-transfer-user", password: "scale-transfer-password" }), headers: { "content-type": "application/json" } }), workerEnv);
    cookie = login.headers.get("set-cookie")!.split(";")[0];
  });

  it("keeps production-scale read transfers below the Worker resource budget", async () => {
    vi.setSystemTime(new Date("2026-12-23T12:00:00.000Z"));
    await worker.fetch(request("/api/alerts", { headers: { cookie } }), workerEnv);
    const results: Record<string, number> = {};
    for (const path of ["/api/alerts", "/api/stores", "/api/products", "/api/overview"]) {
      const measurement: TransferMeasurement = { totalCharacters: 0 };
      const response = await worker.fetch(request(path, { headers: { cookie } }), { ...workerEnv, DB: createMeasuredDatabase(database, measurement) });
      results[path] = measurement.totalCharacters;
      console.log(`${path} transferred ${measurement.totalCharacters} characters`);
      expect(response.status, path).toBe(200);
      if (path === "/api/products") {
        const products = await response.clone().json() as Array<{ id: string; recent4WeeksSales?: number }>;
        expect(products.find((product) => product.id === "P-SCALE-01")?.recent4WeeksSales ?? 0).toBeGreaterThan(0);
      }
    }
    expect(Object.keys(results)).toHaveLength(4);
    Object.entries(results).forEach(([path, totalCharacters]) => {
      expect(totalCharacters, path).toBeLessThan(8_000_000);
    });
    vi.useRealTimers();
  });
});
