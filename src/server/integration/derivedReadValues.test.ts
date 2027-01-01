import { env } from "cloudflare:test";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { buildUserUpsertSql } from "../../../scripts/user-upsert";
import { hashPassword } from "../domain/passwordHash";
import worker from "../../worker/index";
import { seedFictionalTrendFixture } from "./fictionalTrendFixture";

type MigrationMap = Record<string, string>;
type FixtureMap = Record<string, string>;
type Role = "owner" | "store-user";

declare global {
  interface ImportMeta {
    glob: (pattern: string, options: { query: string; import: "default"; eager: true }) => MigrationMap;
  }
}

const migrations = import.meta.glob("../../../migrations/*.sql", { query: "?raw", import: "default", eager: true });
const migration0015Files = import.meta.glob("../../../migrations/0015_sales_read_model.sql", { query: "?raw", import: "default", eager: true });
const migration0015 = migration0015Files["../../../migrations/0015_sales_read_model.sql"] ?? "";
const migration0016Files = import.meta.glob("../../../migrations/0016_purchase_costs.sql", { query: "?raw", import: "default", eager: true });
const migration0016 = migration0016Files["../../../migrations/0016_purchase_costs.sql"] ?? "";
const migration0020Files = import.meta.glob("../../../migrations/0029_sales_month_days.sql", { query: "?raw", import: "default", eager: true });
const migration0020 = migration0020Files["../../../migrations/0029_sales_month_days.sql"] ?? "";
const migration0032Files = import.meta.glob("../../../migrations/0032_sales_product_year_weeks.sql", { query: "?raw", import: "default", eager: true });
const migration0032 = migration0032Files["../../../migrations/0032_sales_product_year_weeks.sql"] ?? "";
const fixtures = import.meta.glob("./derivedReadValues/*.json", { query: "?raw", import: "default", eager: true }) as FixtureMap;
const database = env.DB;
const allowLogin = { limit: async () => ({ success: true }) };
const workerEnv = { DB: database, ASSETS: { fetch: async () => new Response() }, DEMAND_FORECAST_ENABLED: "true", LOGIN_IP_USER_LIMITER: allowLogin, LOGIN_IP_LIMITER: allowLogin };
const tenantId = "T-SAMPLE";
const productIds = ["P-DERIVED-A", "P-DERIVED-B", "P-DERIVED-NONE", "P-DERIVED-OLD"];
const roles = ["owner", "store-user"] as const;
const request = (path: string, init?: RequestInit) => new Request(`https://test.local${path}`, init);
const paths = [
  "/api/alerts",
  "/api/alerts?storeId=S-001",
  "/api/products",
  "/api/products?storeId=S-001",
  "/api/products/P-DERIVED-A",
  "/api/stores",
  "/api/overview",
  "/api/alerts/summary",
  "/api/alerts/summary?storeId=S-001",
] as const;

const applyMigration = async (sql: string) => {
  const statements = sql.split(";").map((value) => value.trim()).filter(Boolean);
  for (let index = 0; index < statements.length; index += 50)
    await database.batch(statements.slice(index, index + 50).map((statement) => database.prepare(statement)));
};

const applyMigrations = async () => {
  for (const sql of [...Object.entries(migrations).sort(([left], [right]) => left.localeCompare(right)).map(([, value]) => value)]) await applyMigration(sql);
};

const normalize = (value: unknown): unknown => {
  let generatedId = 0;
  let generatedTimestamp = 0;
  const visit = (entry: unknown, key?: string): unknown => {
    if (Array.isArray(entry)) return entry.map((item) => visit(item));
    if (!entry || typeof entry !== "object") {
      if (key === "id" && typeof entry === "string" && /^[0-9a-f-]{36}$/i.test(entry)) return `GENERATED-ID-${generatedId++}`;
      if ((key === "createdAt" || key === "changedAt" || key === "at") && typeof entry === "string") return `GENERATED-TIMESTAMP-${generatedTimestamp++}`;
      return entry;
    }
    return Object.fromEntries(Object.entries(entry).map(([name, item]) => [name, visit(item, name)]));
  };
  return visit(value);
};

const fixtureKey = (role: Role, path: string) => `${role}_${path.replaceAll("/", "_").replace(/^_/, "").replaceAll("?", "_").replaceAll("=", "-")}`;

describe("derived read values", () => {
  const cookies = new Map<Role, string>();

  beforeAll(async () => {
    vi.setSystemTime(new Date("2026-12-23T12:00:00.000Z"));
    await applyMigrations();
    await database.batch([
      database.prepare("DELETE FROM products WHERE tenant_id=? AND id LIKE 'P-DERIVED-%'").bind(tenantId),
      database.prepare("DELETE FROM stock_snapshots WHERE tenant_id=? AND product_id LIKE 'P-DERIVED-%'").bind(tenantId),
      database.prepare("DELETE FROM sales_daily_weekday WHERE tenant_id=? AND product_id LIKE 'P-DERIVED-%'").bind(tenantId),
      database.prepare("DELETE FROM sales_product_year WHERE tenant_id=? AND product_id LIKE 'P-DERIVED-%'").bind(tenantId),
    ]);
    await database.batch([
      database.prepare("INSERT INTO products(id,name,code,jan,department,condition,price,lead_time_days,safety_stock,target_stock,tenant_id) VALUES(?,?,?,?,?,?,?,?,?,?,?)").bind("P-DERIVED-A", "Derived intermittent demand", "C-DERIVED-A", "9780000009001", "book", "new", 1200, 7, 3, 10, tenantId),
      database.prepare("INSERT INTO products(id,name,code,jan,department,condition,price,lead_time_days,safety_stock,target_stock,tenant_id) VALUES(?,?,?,?,?,?,?,?,?,?,?)").bind("P-DERIVED-B", "Derived current demand", "C-DERIVED-B", "9780000009002", "book", "new", 1800, 8, 2, 8, tenantId),
      database.prepare("INSERT INTO products(id,name,code,jan,department,condition,price,lead_time_days,safety_stock,target_stock,tenant_id) VALUES(?,?,?,?,?,?,?,?,?,?,?)").bind("P-DERIVED-NONE", "Derived no sales", "C-DERIVED-NONE", "9780000009003", "book", "new", 900, 6, 1, 5, tenantId),
      database.prepare("INSERT INTO products(id,name,code,jan,department,condition,price,lead_time_days,safety_stock,target_stock,tenant_id) VALUES(?,?,?,?,?,?,?,?,?,?,?)").bind("P-DERIVED-OLD", "Derived old sales", "C-DERIVED-OLD", "9780000009004", "book", "new", 700, 5, 1, 4, tenantId),
    ]);
    await seedFictionalTrendFixture(database, "漫画");
    for (const storeId of ["S-001", "S-002", "S-003"]) {
      for (const productId of productIds)
        await database.prepare("INSERT INTO stock_snapshots(store_id,product_id,on_hand,in_transit,on_order,as_of,tenant_id) VALUES(?,?,?,?,?,?,?)").bind(storeId, productId, productId === "P-DERIVED-NONE" ? 20 : 0, 0, 0, "2026-12-22", tenantId).run();
    }
    const sales = [
      ["S-001", "P-DERIVED-A", "2025-12-15", 4], ["S-001", "P-DERIVED-A", "2026-09-29", 1], ["S-001", "P-DERIVED-A", "2026-09-30", 2], ["S-001", "P-DERIVED-A", "2026-10-01", 3], ["S-001", "P-DERIVED-A", "2026-12-05", 5], ["S-001", "P-DERIVED-A", "2026-12-24", 7], ["S-002", "P-DERIVED-A", "2026-09-30", 11], ["S-002", "P-DERIVED-A", "2026-11-15", 13],
      ["S-001", "P-DERIVED-B", "2025-01-05", 6], ["S-001", "P-DERIVED-B", "2026-03-10", 8], ["S-002", "P-DERIVED-B", "2026-12-01", 9], ["S-002", "P-DERIVED-B", "2026-12-20", 0],
      ["S-001", "P-DERIVED-OLD", "2025-02-01", 12], ["S-003", "P-DERIVED-OLD", "2025-11-01", 2],
    ] as const;
    await database.batch(sales.map(([storeId, productId, soldOn, quantity]) => database.prepare("INSERT INTO sales_daily_weekday(store_id,product_id,sold_on,quantity,tenant_id) VALUES(?,?,?,?,?)").bind(storeId, productId, soldOn, quantity, tenantId)));
    await database.prepare("INSERT INTO sales_product_year SELECT product_id,substr(sold_on,1,4),tenant_id,SUM(quantity),json_group_array(json_object('storeId',store_id,'productId',product_id,'soldOn',sold_on,'quantity',quantity) ORDER BY rowid) FROM sales_daily_weekday WHERE tenant_id=? AND product_id LIKE 'P-DERIVED-%' GROUP BY product_id,substr(sold_on,1,4),tenant_id").bind(tenantId).run();
    await applyMigration(migration0015);
    await applyMigration(migration0016);
    await applyMigration(migration0020);
    await applyMigration(migration0032);
    await database.prepare(buildUserUpsertSql("derived-owner", "Derived owner", await hashPassword("derived-owner-password"), "owner", tenantId, ["OU-T-SAMPLE"])).run();
    await database.prepare(buildUserUpsertSql("derived-store-user", "Derived store user", await hashPassword("derived-store-user-password"), "scoped-admin", tenantId, ["OU-S-001"])).run();
    for (const [role, userId, password] of [["owner", "derived-owner", "derived-owner-password"], ["store-user", "derived-store-user", "derived-store-user-password"]] as const) {
      const login = await worker.fetch(request("/api/auth/login", { method: "POST", body: JSON.stringify({ userId, password }), headers: { "content-type": "application/json" } }), workerEnv);
      expect(login.status).toBe(200);
      cookies.set(role, login.headers.get("set-cookie")!.split(";")[0]);
    }
  });

  const invoke = async (role: Role, path: string) => {
    const response = await worker.fetch(request(path, { headers: { cookie: cookies.get(role)! } }), workerEnv);
    expect(response.status, `${role} ${path}`).toBe(200);
    return response.json();
  };

  it("keeps all derived HTTP response bodies unchanged", async () => {
    const actual = new Map<string, unknown>();
    for (const role of roles)
      for (const path of paths) actual.set(fixtureKey(role, path), normalize(await invoke(role, path)));
    expect(Object.keys(fixtures)).toHaveLength(roles.length * paths.length);
    for (const [key, body] of actual) {
      const fixture = fixtures[`./derivedReadValues/${key}.json`];
      expect(fixture, key).toBeDefined();
      expect(body, key).toMatchObject(JSON.parse(fixture!));
    }
  });

  it("reflects a sales import in every derived read", async () => {
    const before = new Map<string, string>();
    for (const role of roles)
      for (const path of paths) before.set(`${role}:${path}`, JSON.stringify(normalize(await invoke(role, path))));
    const response = await worker.fetch(request("/api/imports", { method: "POST", headers: { cookie: cookies.get("owner")!, "content-type": "application/json" }, body: JSON.stringify({ kind: "sales", csv: "jan,store,date,onHand,quantity\n9780000009001,S-001,2026-12-22,0,19", mapping: { jan: "jan", store: "store", date: "date", onHand: "onHand", quantity: "quantity" } }) }), workerEnv);
    expect(response.status).toBe(200);
    for (const role of ["owner", "store-user"] as const) {
      for (const path of ["/api/products", "/api/products?storeId=S-001", "/api/products/P-DERIVED-A", "/api/alerts/summary", "/api/alerts/summary?storeId=S-001"])
        expect(JSON.stringify(normalize(await invoke(role, path))), `${role} ${path}`).not.toBe(before.get(`${role}:${path}`));
    }
  });
});
