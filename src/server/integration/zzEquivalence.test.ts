import { env } from "cloudflare:test";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { buildUserUpsertSql } from "../../../scripts/user-upsert";
import { hashPassword } from "../domain/passwordHash";
import worker from "../../worker/index";


const migrations = import.meta.glob("../../../migrations/*.sql", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;
const salesReadModelMigrations = [
  "0015_sales_read_model.sql",
  "0029_sales_month_days.sql",
  "0032_sales_product_year_weeks.sql",
].map((name) => migrations[`../../../migrations/${name}`] ?? "");
const tenantId = "T-SAMPLE";
const scaleProductCount = 60;
const request = (path: string, init?: RequestInit) =>
  new Request(`https://test.local${path}`, init);

const normaliseResponseBody = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(normaliseResponseBody);
  if (value !== null && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([key, nestedValue]) => [
        key,
        key === "id" && typeof nestedValue === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(nestedValue)
          ? "00000000-0000-0000-0000-000000000000"
          : normaliseResponseBody(nestedValue),
      ]),
    );
  return value;
};

const responseDigest = async (response: Response, normaliseVolatileFields = false) => {
  const body = normaliseVolatileFields
    ? JSON.stringify(normaliseResponseBody(await response.json()))
    : await response.text();
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(body));
  return {
    length: body.length,
    sha256: [...new Uint8Array(digest)].map((value) => value.toString(16).padStart(2, "0")).join(""),
  };
};

const applyMigrations = async (database: D1Database) => {
  for (const sql of Object.entries(migrations)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([, value]) => value)) {
    const statements = sql
      .split(";")
      .map((value) => value.trim())
      .filter(Boolean);
    for (let index = 0; index < statements.length; index += 50) {
      await database.batch(
        statements
          .slice(index, index + 50)
          .map((statement) => database.prepare(statement)),
      );
    }
  }
};

const applySalesReadModelBackfills = async (database: D1Database) => {
  for (const sql of salesReadModelMigrations) {
    const statements = sql
      .split(";")
      .map((value) => value.trim())
      .filter(Boolean);
    for (let index = 0; index < statements.length; index += 50)
      await database.batch(
        statements
          .slice(index, index + 50)
          .map((statement) => database.prepare(statement)),
      );
  }
};

describe("products list response computation", () => {
  const database = env.DB;
  const workerEnv = {
    DB: database,
    ASSETS: { fetch: async () => new Response() },
    DEMAND_FORECAST_ENABLED: "true",
    LOGIN_IP_LIMITER: { limit: async () => ({ success: true }) },
    LOGIN_IP_USER_LIMITER: { limit: async () => ({ success: true }) },
  };
  let cookie = "";

  beforeAll(async () => {
    await applyMigrations(database);
    for (let index = 1; index <= scaleProductCount; index++) {
      const id = `P-SCALE-${String(index).padStart(2, "0")}`;
      await database
        .prepare(
          "INSERT INTO products(id,name,code,jan,department,condition,price,lead_time_days,safety_stock,target_stock,tenant_id) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
        )
        .bind(
          id,
          `Scale ${index}`,
          id,
          id,
          "book",
          "new",
          100,
          7,
          1,
          5,
          tenantId,
        )
        .run();
      await database
        .prepare(
          "INSERT INTO stock_snapshots (store_id,product_id,on_hand,in_transit,on_order,as_of,tenant_id) SELECT id,?,3,0,0,'2026-12-22',? FROM stores",
        )
        .bind(id, tenantId)
        .run();
    }
    await database
      .prepare(
        `WITH RECURSIVE day(n) AS (SELECT 0 UNION ALL SELECT n+1 FROM day WHERE n<364),
      prod(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM prod WHERE i<${scaleProductCount})
      INSERT INTO sales_daily_weekday (store_id, product_id, sold_on, quantity, tenant_id)
      SELECT s.id, 'P-SCALE-' || printf('%02d', prod.i), date('2026-01-01', '+' || day.n || ' days'), (day.n + prod.i) % 3 + 1, '${tenantId}'
      FROM prod CROSS JOIN day CROSS JOIN stores s`,
      )
      .run();
    await database
      .prepare(
        "DELETE FROM sales_product_year WHERE tenant_id=? AND year='2026' AND product_id LIKE 'P-SCALE-%'",
      )
      .bind(tenantId)
      .run();
    await database
      .prepare(
        "INSERT INTO sales_product_year SELECT product_id,substr(sold_on,1,4),tenant_id,SUM(quantity),json_group_array(json_object('storeId',store_id,'productId',product_id,'soldOn',sold_on,'quantity',quantity) ORDER BY rowid) FROM sales_daily_weekday WHERE product_id LIKE 'P-SCALE-%' AND tenant_id=? AND substr(sold_on,1,4)='2026' GROUP BY product_id,substr(sold_on,1,4),tenant_id",
      )
      .bind(tenantId)
      .run();
    await applySalesReadModelBackfills(database);
    await database
      .prepare(
        buildUserUpsertSql(
          "scale-read-user",
          "Scale read",
          await hashPassword("scale-read-password"),
          "scoped-admin",
          tenantId,
          ["OU-S-001"],
        ),
      )
      .run();
    const login = await worker.fetch(
      request("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({
          userId: "scale-read-user",
          password: "scale-read-password",
        }),
        headers: { "content-type": "application/json", "CF-Connecting-IP": "192.0.2.1" },
      }),
      workerEnv,
    );
    cookie = login.headers.get("set-cookie")!.split(";")[0];
  });

  it.each(["/api/dashboard", "/api/alerts", "/api/inventory", "/api/products", "/api/products?asOf=2026-12-23", "/api/products?asOf=2026-12-23&storeId=S-001"])("prints the %s response digest", async (path) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-23T12:00:00.000Z"));
    try {
      const response = await worker.fetch(request(path, { headers: { cookie } }), workerEnv);
      expect(response.status).toBe(200);
      process.stdout.write(`DIGEST ${path} ${JSON.stringify(await responseDigest(response, true))}\n`);
    } finally {
      vi.useRealTimers();
    }
  });
});
