import { env } from "cloudflare:test";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { buildUserUpsertSql } from "../../../scripts/user-upsert";
import { hashPassword } from "../domain/passwordHash";
import worker from "../../worker/index";

const migrations = import.meta.glob("../../../migrations/*.sql", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const migration0015Files = import.meta.glob("../../../migrations/0015_sales_read_model.sql", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const migration0015 = migration0015Files["../../../migrations/0015_sales_read_model.sql"] ?? "";
const migration0016Files = import.meta.glob("../../../migrations/0016_purchase_costs.sql", { query: "?raw", import: "default", eager: true });
const migration0016 = migration0016Files["../../../migrations/0016_purchase_costs.sql"] ?? "";
const migration0020Files = import.meta.glob("../../../migrations/0029_sales_month_days.sql", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const migration0020 = migration0020Files["../../../migrations/0029_sales_month_days.sql"] ?? "";
const migration0032Files = import.meta.glob("../../../migrations/0032_sales_product_year_weeks.sql", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const migration0032 = migration0032Files["../../../migrations/0032_sales_product_year_weeks.sql"] ?? "";
const database = env.DB;
const tenantId = "T-SAMPLE";
const productIds = ["P-REBUILD-A", "P-REBUILD-B", "P-REBUILD-C", "P-REBUILD-D"];
const request = (path: string, init?: RequestInit) => new Request(`https://test.local${path}`, init);

const applyMigration = async (sql: string) => {
  const statements = sql.split(";").map((value) => value.trim()).filter(Boolean);
  for (let index = 0; index < statements.length; index += 50) await database.batch(statements.slice(index, index + 50).map((statement) => database.prepare(statement)));
};

const applyMigrations = async () => {
  for (const sql of Object.entries(migrations).sort(([left], [right]) => left.localeCompare(right)).map(([, value]) => value)) await applyMigration(sql);
};

const rebuildSalesProductYear = async (productId: string, year: string) => {
  await database.prepare("DELETE FROM sales_product_year WHERE product_id=? AND tenant_id=? AND year=?").bind(productId, tenantId, year).run();
  await database.prepare("INSERT INTO sales_product_year SELECT product_id,substr(sold_on,1,4),tenant_id,SUM(quantity),json_group_array(json_object('storeId',store_id,'productId',product_id,'soldOn',sold_on,'quantity',quantity) ORDER BY rowid) FROM sales_daily_weekday WHERE product_id=? AND tenant_id=? AND substr(sold_on,1,4)=? GROUP BY product_id,substr(sold_on,1,4),tenant_id").bind(productId, tenantId, year).run();
};

describe("sales read model rebuild", () => {
  let cookie = "";

  beforeAll(async () => {
    vi.setSystemTime(new Date("2028-12-23T12:00:00.000Z"));
    await applyMigrations();
    await database.batch([
      database.prepare("INSERT INTO products(id,name,code,jan,department,condition,price,lead_time_days,safety_stock,target_stock,tenant_id) VALUES(?,?,?,?,?,?,?,?,?,?,?)").bind("P-REBUILD-A", "Rebuild existing year", "C-REBUILD-A", "9780000009101", "book", "new", 1000, 7, 1, 5, tenantId),
      database.prepare("INSERT INTO products(id,name,code,jan,department,condition,price,lead_time_days,safety_stock,target_stock,tenant_id) VALUES(?,?,?,?,?,?,?,?,?,?,?)").bind("P-REBUILD-B", "Rebuild new year", "C-REBUILD-B", "9780000009102", "book", "new", 1000, 7, 1, 5, tenantId),
      database.prepare("INSERT INTO products(id,name,code,jan,department,condition,price,lead_time_days,safety_stock,target_stock,tenant_id) VALUES(?,?,?,?,?,?,?,?,?,?,?)").bind("P-REBUILD-C", "Rebuild unaffected", "C-REBUILD-C", "9780000009103", "book", "new", 1000, 7, 1, 5, tenantId),
      database.prepare("INSERT INTO products(id,name,code,jan,department,condition,price,lead_time_days,safety_stock,target_stock,tenant_id) VALUES(?,?,?,?,?,?,?,?,?,?,?)").bind("P-REBUILD-D", "Rebuild deleted year", "C-REBUILD-D", "9780000009104", "book", "new", 1000, 7, 1, 5, tenantId),
    ]);
    for (const productId of productIds) await database.prepare("INSERT INTO stock_snapshots(store_id,product_id,on_hand,in_transit,on_order,as_of,tenant_id) VALUES(?,?,?,?,?,?,?)").bind("S-001", productId, 10, 0, 0, "2028-12-22", tenantId).run();
    await database.batch([
      database.prepare("INSERT INTO sales_daily(store_id,product_id,sold_on,quantity,tenant_id) VALUES(?,?,?,?,?)").bind("S-001", "P-REBUILD-A", "2028-10-15", 3, tenantId),
      database.prepare("INSERT INTO sales_daily_weekday(store_id,product_id,sold_on,quantity,tenant_id) VALUES(?,?,?,?,?)").bind("S-001", "P-REBUILD-A", "2028-10-15", 3, tenantId),
      database.prepare("INSERT INTO sales_daily(store_id,product_id,sold_on,quantity,tenant_id) VALUES(?,?,?,?,?)").bind("S-001", "P-REBUILD-C", "2028-11-01", 4, tenantId),
      database.prepare("INSERT INTO sales_daily_weekday(store_id,product_id,sold_on,quantity,tenant_id) VALUES(?,?,?,?,?)").bind("S-001", "P-REBUILD-C", "2028-11-01", 4, tenantId),
      database.prepare("INSERT INTO sales_daily(store_id,product_id,sold_on,quantity,tenant_id) VALUES(?,?,?,?,?)").bind("S-001", "P-REBUILD-C", "2028-12-20", 6, tenantId),
      database.prepare("INSERT INTO sales_daily_weekday(store_id,product_id,sold_on,quantity,tenant_id) VALUES(?,?,?,?,?)").bind("S-001", "P-REBUILD-C", "2028-12-20", 6, tenantId),
      database.prepare("INSERT INTO sales_daily(store_id,product_id,sold_on,quantity,tenant_id) VALUES(?,?,?,?,?)").bind("S-001", "P-REBUILD-D", "2028-11-15", 9, tenantId),
      database.prepare("INSERT INTO sales_daily_weekday(store_id,product_id,sold_on,quantity,tenant_id) VALUES(?,?,?,?,?)").bind("S-001", "P-REBUILD-D", "2028-11-15", 9, tenantId),
    ]);
    for (const productId of ["P-REBUILD-A", "P-REBUILD-C", "P-REBUILD-D"]) await rebuildSalesProductYear(productId, "2028");
    await applyMigration(migration0015);
    await applyMigration(migration0016);
    await applyMigration(migration0020);
    await applyMigration(migration0032);

    await database.prepare("INSERT INTO sales_daily(store_id,product_id,sold_on,quantity,tenant_id) VALUES(?,?,?,?,?)").bind("S-001", "P-REBUILD-A", "2028-11-15", 7, tenantId).run();
    await database.prepare("INSERT INTO sales_daily_weekday(store_id,product_id,sold_on,quantity,tenant_id) VALUES(?,?,?,?,?)").bind("S-001", "P-REBUILD-A", "2028-11-15", 7, tenantId).run();
    await rebuildSalesProductYear("P-REBUILD-A", "2028");
    await database.prepare("INSERT INTO sales_daily(store_id,product_id,sold_on,quantity,tenant_id) VALUES(?,?,?,?,?)").bind("S-001", "P-REBUILD-B", "2028-11-15", 5, tenantId).run();
    await database.prepare("INSERT INTO sales_daily_weekday(store_id,product_id,sold_on,quantity,tenant_id) VALUES(?,?,?,?,?)").bind("S-001", "P-REBUILD-B", "2028-11-15", 5, tenantId).run();
    await rebuildSalesProductYear("P-REBUILD-B", "2028");
    await database.prepare("DELETE FROM sales_product_year WHERE product_id=? AND tenant_id=? AND year=?").bind("P-REBUILD-D", tenantId, "2028").run();
    await database.prepare(buildUserUpsertSql("sales-read-model-user", "Sales read model", await hashPassword("sales-read-model-password"), "owner", tenantId, ["OU-T-SAMPLE"])).run();
    const allowLogin = { limit: async () => ({ success: true }) };
    const login = await worker.fetch(request("/api/auth/login", { method: "POST", body: JSON.stringify({ userId: "sales-read-model-user", password: "sales-read-model-password" }), headers: { "content-type": "application/json" } }), { DB: database, ASSETS: { fetch: async () => new Response() }, DEMAND_FORECAST_ENABLED: "true", LOGIN_IP_USER_LIMITER: allowLogin, LOGIN_IP_LIMITER: allowLogin });
    cookie = login.headers.get("set-cookie")!.split(";")[0];
  });

  it("keeps unaffected reads complete during statement-by-statement rebuild and applies source changes", async () => {
    const invoke = async (productId: string) => {
      const response = await worker.fetch(request(`/api/products/${productId}`, { headers: { cookie } }), { DB: database, ASSETS: { fetch: async () => new Response() }, DEMAND_FORECAST_ENABLED: "true" });
      expect(response.status, productId).toBe(200);
      return response.json() as Promise<{ monthlySales: number[]; weeklySales?: number[] }>;
    };
    const unchanged = await invoke("P-REBUILD-C");
    const statements = migration0015.split(";").map((value) => value.trim()).filter(Boolean);
    for (const statement of statements) {
      await database.prepare(statement).run();
      const actual = await invoke("P-REBUILD-C");
      expect.soft(actual.monthlySales, "P-REBUILD-C monthlySales").toEqual(unchanged.monthlySales);
      expect.soft(actual.weeklySales, "P-REBUILD-C weeklySales").toEqual(unchanged.weeklySales);
    }
    await expect(invoke("P-REBUILD-A")).resolves.toMatchObject({ monthlySales: [0, 0, 0, 0, 0, 0, 0, 0, 0, 3, 7, 0], weeklySales: [0, 0, 3, 0, 0, 0, 7, 0, 0, 0, 0, 0] });
    await expect(invoke("P-REBUILD-B")).resolves.toMatchObject({ monthlySales: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 5, 0], weeklySales: [0, 0, 0, 0, 0, 0, 5, 0, 0, 0, 0, 0] });
    const deletedProduct = await invoke("P-REBUILD-D");
    expect(deletedProduct.monthlySales).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
    expect(deletedProduct.weeklySales ?? []).toEqual([]);
  });
});
