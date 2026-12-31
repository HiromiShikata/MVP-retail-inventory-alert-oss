import { env } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { buildUserUpsertSql } from "../../../scripts/user-upsert";
import { hashPassword } from "../domain/passwordHash";
import worker from "../../worker/index";

type MigrationMap = Record<string, string>;

declare global {
  interface ImportMeta {
    glob: (pattern: string, options: { query: string; import: "default"; eager: true }) => MigrationMap;
  }
}

const migrations = import.meta.glob("../../../migrations/*.sql", { query: "?raw", import: "default", eager: true });
const database = env.DB;
const tenantId = "T-STOCKTAKE";
const request = (path: string, init?: RequestInit) => new Request(`https://test.local${path}`, init);

const applyMigration = async (sql: string) => {
  const statements = sql.split(";").map((value) => value.trim()).filter(Boolean);
  for (let index = 0; index < statements.length; index += 50)
    await database.batch(statements.slice(index, index + 50).map((statement) => database.prepare(statement)));
};

const applyMigrations = async () => {
  for (const sql of Object.entries(migrations).sort(([left], [right]) => left.localeCompare(right)).map(([, value]) => value)) await applyMigration(sql);
};

describe("D1 imports through the router", () => {
  let cookie = "";

  beforeAll(async () => {
    await applyMigrations();
    await database.batch([
      database.prepare("DELETE FROM stock_counts WHERE tenant_id=?").bind(tenantId),
      database.prepare("DELETE FROM stock_daily WHERE tenant_id=?").bind(tenantId),
      database.prepare("DELETE FROM stock_snapshots WHERE tenant_id=?").bind(tenantId),
      database.prepare("DELETE FROM imports WHERE tenant_id=?").bind(tenantId),
      database.prepare("DELETE FROM products WHERE tenant_id=?").bind(tenantId),
      database.prepare("DELETE FROM stores WHERE tenant_id=?").bind(tenantId),
      database.prepare("DELETE FROM tenants WHERE id=?").bind(tenantId),
    ]);
    await database.prepare("INSERT INTO tenants(id,name,created_at) VALUES(?,?,?)").bind(tenantId, "Test tenant", "2026-12-25").run();
    await database.batch([
      database.prepare("INSERT INTO stores(id,name,tenant_id) VALUES(?,?,?)").bind("S-STOCKTAKE", "Test store", tenantId),
      database.prepare("INSERT INTO stores(id,name,tenant_id) VALUES(?,?,?)").bind("S-ZERO-DELTA", "Zero delta store", tenantId),
      database.prepare("INSERT INTO products(id,name,code,jan,department,condition,price,lead_time_days,safety_stock,target_stock,tenant_id) VALUES(?,?,?,?,?,?,?,?,?,?,?)").bind("P-STOCKTAKE", "Test product", "C-STOCKTAKE", "4900000000001", "book", "new", 100, 7, 2, 10, tenantId),
      database.prepare("INSERT INTO products(id,name,code,jan,department,condition,price,lead_time_days,safety_stock,target_stock,tenant_id) VALUES(?,?,?,?,?,?,?,?,?,?,?)").bind("P-ZERO-DELTA", "Zero delta product", "C-ZERO-DELTA", "4900000000002", "book", "new", 100, 7, 2, 10, tenantId),
      database.prepare("INSERT INTO stock_snapshots(store_id,product_id,on_hand,in_transit,on_order,as_of,tenant_id) VALUES(?,?,?,?,?,?,?)").bind("S-STOCKTAKE", "P-STOCKTAKE", 3, 1, 2, "2026-12-24", tenantId),
      database.prepare("INSERT INTO stock_snapshots(store_id,product_id,on_hand,in_transit,on_order,as_of,tenant_id) VALUES(?,?,?,?,?,?,?)").bind("S-ZERO-DELTA", "P-ZERO-DELTA", 3, 0, 0, "2026-12-24", tenantId),
    ]);
    await database.prepare("INSERT INTO sales_daily_weekday(store_id,product_id,sold_on,quantity,tenant_id) VALUES(?,?,?,?,?)").bind("S-STOCKTAKE", "P-STOCKTAKE", "2026-12-24", 4, tenantId).run();
    await database.prepare(buildUserUpsertSql("stocktake-owner", "Test owner", await hashPassword("stocktake-password"), "owner", tenantId)).run();
    const allowLogin = { limit: async () => ({ success: true }) };
    const login = await worker.fetch(request("/api/auth/login", { method: "POST", body: JSON.stringify({ userId: "stocktake-owner", password: "stocktake-password" }), headers: { "content-type": "application/json" } }), { ...env, DB: database, ASSETS: { fetch: async () => new Response() }, LOGIN_IP_USER_LIMITER: allowLogin, LOGIN_IP_LIMITER: allowLogin });
    expect(login.status).toBe(200);
    cookie = login.headers.get("set-cookie")!.split(";")[0];
  });

  it("writes stocktake book difference, replaces on-hand, and overwrites same store/JAN/date", async () => {
    const first = await worker.fetch(request("/api/imports", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ kind: "stocktake", csv: "JAN,店舗,実在庫数,棚卸日\n4900000000001,S-STOCKTAKE,2,2026/12/25", mapping: { jan: "JAN", store: "店舗", countedQuantity: "実在庫数", countedOn: "棚卸日" } }) }), { ...env, DB: database, ASSETS: { fetch: async () => new Response() } });
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ inserted: 1, duplicates: 0, rejected: [] });
    const second = await worker.fetch(request("/api/imports", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ kind: "stocktake", csv: "JAN,店舗,実在庫数,棚卸日\n4900000000001,S-STOCKTAKE,5,2026-12-25", mapping: { jan: "JAN", store: "店舗", countedQuantity: "実在庫数", countedOn: "棚卸日" } }) }), { ...env, DB: database, ASSETS: { fetch: async () => new Response() } });
    expect(second.status).toBe(200);
    expect(await second.json()).toEqual({ inserted: 1, duplicates: 0, rejected: [] });

    expect(await database.prepare("SELECT on_hand FROM stock_snapshots WHERE tenant_id=? AND store_id=? AND product_id=?").bind(tenantId, "S-STOCKTAKE", "P-STOCKTAKE").first()).toMatchObject({ on_hand: 5 });
    expect(await database.prepare("SELECT book_quantity,counted_quantity,difference FROM stock_counts WHERE tenant_id=? AND store_id=? AND product_id=? AND counted_on=?").bind(tenantId, "S-STOCKTAKE", "P-STOCKTAKE", "2026-12-25").first()).toEqual({ book_quantity: 3, counted_quantity: 5, difference: 2 });
    expect(await database.prepare("SELECT COUNT(*) AS count FROM stock_daily WHERE tenant_id=? AND store_id=? AND product_id=? AND stock_date=?").bind(tenantId, "S-STOCKTAKE", "P-STOCKTAKE", "2026-12-25").first()).toEqual({ count: 1 });
  });

  it("keeps one stock_daily row per store, product, and date and reflects stockout history in summary", async () => {
    await database.prepare("DELETE FROM stock_daily WHERE tenant_id=?").bind(tenantId).run();
    await database.batch([
      database.prepare("INSERT INTO stores(id,name,tenant_id) VALUES(?,?,?)").bind("S-STOCK-2", "Second store", tenantId),
    ]);
    const dates = ["2026/12/22", "2026/12/23", "2026/12/24"];
    const importedRows = [
      ["4900000000001", "S-STOCKTAKE", dates[0], "1"], ["4900000000001", "S-STOCKTAKE", dates[1], "0"], ["4900000000001", "S-STOCKTAKE", dates[2], "1"],
      ["4900000000001", "S-STOCK-2", dates[0], "2"], ["4900000000001", "S-STOCK-2", dates[1], "3"], ["4900000000001", "S-STOCK-2", dates[2], "4"],
    ];
    const csv = ["JAN,店舗,日付,在庫数", ...importedRows.map((row) => row.join(","))].join("\n");
    const response = await worker.fetch(request("/api/imports", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ kind: "stock", csv, mapping: { jan: "JAN", store: "店舗", date: "日付", onHand: "在庫数" } }) }), { ...env, DB: database, ASSETS: { fetch: async () => new Response() } });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ inserted: 6, duplicates: 0, rejected: [] });
    expect((await database.prepare("SELECT store_id,product_id,stock_date,on_hand FROM stock_daily WHERE tenant_id=? ORDER BY store_id,product_id,stock_date").bind(tenantId).all()).results).toEqual([
      { store_id: "S-STOCK-2", product_id: "P-STOCKTAKE", stock_date: "2026-12-22", on_hand: 2 },
      { store_id: "S-STOCK-2", product_id: "P-STOCKTAKE", stock_date: "2026-12-23", on_hand: 3 },
      { store_id: "S-STOCK-2", product_id: "P-STOCKTAKE", stock_date: "2026-12-24", on_hand: 4 },
      { store_id: "S-STOCKTAKE", product_id: "P-STOCKTAKE", stock_date: "2026-12-22", on_hand: 1 },
      { store_id: "S-STOCKTAKE", product_id: "P-STOCKTAKE", stock_date: "2026-12-23", on_hand: 0 },
      { store_id: "S-STOCKTAKE", product_id: "P-STOCKTAKE", stock_date: "2026-12-24", on_hand: 1 },
    ]);
    const summary = await worker.fetch(request("/api/alerts/summary", { headers: { cookie } }), { ...env, DB: database, ASSETS: { fetch: async () => new Response() } });
    expect(summary.status).toBe(200);
    expect(await summary.json()).toEqual(expect.objectContaining({ stockoutRate: 1 / 3 }));
  });

  it("returns the contract rejection reasons for invalid stocktake rows", async () => {
    const response = await worker.fetch(request("/api/imports", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ kind: "stocktake", csv: "JAN,店舗,実在庫数,棚卸日\n,S-STOCKTAKE,2,2026-12-25\n4900000000099,S-STOCKTAKE,2,2026-12-25\n4900000000001,UNKNOWN,2,2026-12-25\n4900000000001,S-STOCKTAKE,-1,2026-12-25\n4900000000001,S-STOCKTAKE,2,2026-02-30", mapping: { jan: "JAN", store: "店舗", countedQuantity: "実在庫数", countedOn: "棚卸日" } }) }), { ...env, DB: database, ASSETS: { fetch: async () => new Response() } });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ inserted: 0, duplicates: 0, rejected: [
      { line: 2, reason: "JANがありません" },
      { line: 3, reason: "商品が未登録です" },
      { line: 4, reason: "店舗が未登録です" },
      { line: 5, reason: "実在庫数が不正です" },
      { line: 6, reason: "棚卸日が不正です" },
    ] });
  });

  it("registers every valid row in a first column-mapped import", async () => {
    const csv = "JAN,店舗,実在庫数,棚卸日\n4900000000001,S-STOCKTAKE,7,2026-12-28\n4900000000001,S-STOCKTAKE,8,2026-12-29";
    const response = await worker.fetch(request("/api/imports", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ kind: "stocktake", csv, mapping: { jan: "JAN", store: "店舗", countedQuantity: "実在庫数", countedOn: "棚卸日" } }) }), { ...env, DB: database, ASSETS: { fetch: async () => new Response() } });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ inserted: 2, rejected: [] });
    expect(await database.prepare("SELECT COUNT(*) AS count FROM stock_counts WHERE tenant_id=? AND store_id=? AND product_id=? AND counted_on IN (?,?)").bind(tenantId, "S-STOCKTAKE", "P-STOCKTAKE", "2026-12-28", "2026-12-29").first()).toEqual({ count: 2 });
  });

  it("does not register the same column-mapped rows twice", async () => {
    const csv = "JAN,店舗,実在庫数,棚卸日\n4900000000001,S-STOCKTAKE,9,2026-12-30\n4900000000001,S-STOCKTAKE,10,2026-12-31";
    const init = { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ kind: "stocktake", csv, mapping: { jan: "JAN", store: "店舗", countedQuantity: "実在庫数", countedOn: "棚卸日" } }) } satisfies RequestInit;
    const first = await worker.fetch(request("/api/imports", init), { ...env, DB: database, ASSETS: { fetch: async () => new Response() } });
    expect(first.status).toBe(200);
    expect(await first.json()).toMatchObject({ inserted: 2, rejected: [] });
    const second = await worker.fetch(request("/api/imports", init), { ...env, DB: database, ASSETS: { fetch: async () => new Response() } });
    expect(second.status).toBe(200);
    expect(await second.json()).toEqual({ inserted: 0, duplicates: 2, rejected: [] });
    expect(await database.prepare("SELECT COUNT(*) AS count FROM stock_counts WHERE tenant_id=? AND store_id=? AND product_id=? AND counted_on IN (?,?)").bind(tenantId, "S-STOCKTAKE", "P-STOCKTAKE", "2026-12-30", "2026-12-31").first()).toEqual({ count: 2 });
  });

  it("includes zero duplicates in a first stocktake response", async () => {
    const csv = "JAN,店舗,実在庫数,棚卸日\n4900000000001,S-STOCKTAKE,11,2027-01-01";
    const response = await worker.fetch(request("/api/imports", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ kind: "stocktake", csv, mapping: { jan: "JAN", store: "店舗", countedQuantity: "実在庫数", countedOn: "棚卸日" } }) }), { ...env, DB: database, ASSETS: { fetch: async () => new Response() } });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ inserted: 1, duplicates: 0, rejected: [] });
  });

  it("repeats a rejected stocktake row without counting it as a duplicate", async () => {
    const csv = "JAN,店舗,実在庫数,棚卸日\n4900000000099,S-STOCKTAKE,12,2027-01-02";
    const init = { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ kind: "stocktake", csv, mapping: { jan: "JAN", store: "店舗", countedQuantity: "実在庫数", countedOn: "棚卸日" } }) } satisfies RequestInit;
    const first = await worker.fetch(request("/api/imports", init), { ...env, DB: database, ASSETS: { fetch: async () => new Response() } });
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ inserted: 0, duplicates: 0, rejected: [{ line: 2, reason: "商品が未登録です" }] });
    const second = await worker.fetch(request("/api/imports", init), { ...env, DB: database, ASSETS: { fetch: async () => new Response() } });
    expect(second.status).toBe(200);
    expect(await second.json()).toEqual({ inserted: 0, duplicates: 0, rejected: [{ line: 2, reason: "商品が未登録です" }] });
    expect(await database.prepare("SELECT COUNT(*) AS count FROM stock_counts WHERE tenant_id=? AND store_id=? AND product_id=? AND counted_on=?").bind(tenantId, "S-STOCKTAKE", "P-STOCKTAKE", "2027-01-02").first()).toEqual({ count: 0 });
  });

  it("counts a repeated format-detected sales row as a duplicate", async () => {
    const csv = "取引明細ID,取引日時,店舗コード,商品コード,商品名,部門名,数量,販売単価,値引き後計\nTX-STOCKTAKE-DUPLICATE,2027/01/03 09:00:00,S-STOCKTAKE,4900000000001,Test product,book,2,100,200";
    const init = { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ csv }) } satisfies RequestInit;
    const first = await worker.fetch(request("/api/imports", init), { ...env, DB: database, ASSETS: { fetch: async () => new Response() } });
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ format: "smaregi-sales", inserted: 1, duplicates: 0, rejected: [] });
    const second = await worker.fetch(request("/api/imports", init), { ...env, DB: database, ASSETS: { fetch: async () => new Response() } });
    expect(second.status).toBe(200);
    expect(await second.json()).toEqual({ format: "smaregi-sales", inserted: 0, duplicates: 1, rejected: [] });
  });

  it("does not add a stock movement for a repeated zero-delta stocktake import", async () => {
    const csv = "JAN,店舗,実在庫数,棚卸日\n4900000000002,S-ZERO-DELTA,3,2027-01-04";
    const init = { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ kind: "stocktake", csv, mapping: { jan: "JAN", store: "店舗", countedQuantity: "実在庫数", countedOn: "棚卸日" } }) } satisfies RequestInit;
    const first = await worker.fetch(request("/api/imports", init), { ...env, DB: database, ASSETS: { fetch: async () => new Response() } });
    expect(await first.json()).toEqual({ inserted: 1, duplicates: 0, rejected: [] });
    const afterFirstMovements = await database.prepare("SELECT COUNT(*) AS count FROM stock_movements WHERE tenant_id=? AND store_id=? AND product_id=?").bind(tenantId, "S-ZERO-DELTA", "P-ZERO-DELTA").first();
    const second = await worker.fetch(request("/api/imports", init), { ...env, DB: database, ASSETS: { fetch: async () => new Response() } });
    expect(await second.json()).toEqual({ inserted: 0, duplicates: 1, rejected: [] });
    expect(await database.prepare("SELECT COUNT(*) AS count FROM stock_movements WHERE tenant_id=? AND store_id=? AND product_id=?").bind(tenantId, "S-ZERO-DELTA", "P-ZERO-DELTA").first()).toEqual(afterFirstMovements);
  });

  it("characterizes stocktake re-import on-hand restoration", async () => {
    await database.prepare("UPDATE stores SET code=? WHERE tenant_id=? AND id=?").bind("S-STOCKTAKE", tenantId, "S-STOCKTAKE").run();
    await database.prepare("UPDATE stock_snapshots SET on_hand=3 WHERE tenant_id=? AND store_id=? AND product_id=?").bind(tenantId, "S-STOCKTAKE", "P-STOCKTAKE").run();
    const transactionId = crypto.randomUUID();
    const csv = "JAN,店舗,実在庫数,棚卸日\n4900000000001,S-STOCKTAKE,2,2026-12-26";
    const init = { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ kind: "stocktake", csv, mapping: { jan: "JAN", store: "店舗", countedQuantity: "実在庫数", countedOn: "棚卸日" } }) } satisfies RequestInit;
    await worker.fetch(request("/api/imports", init), { ...env, DB: database, ASSETS: { fetch: async () => new Response() } });
    const salesCsv = `取引明細ID,取引日時,店舗コード,商品コード,商品名,部門名,数量,販売単価,値引き後計\n${transactionId},2026/12/27 09:00:00,S-STOCKTAKE,4900000000001,Test product,book,1,100,100`;
    await worker.fetch(request("/api/imports", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ csv: salesCsv }) }), { ...env, DB: database, ASSETS: { fetch: async () => new Response() } });
    await worker.fetch(request("/api/imports", init), { ...env, DB: database, ASSETS: { fetch: async () => new Response() } });
    expect(await database.prepare("SELECT on_hand FROM stock_snapshots WHERE tenant_id=? AND store_id=? AND product_id=?").bind(tenantId, "S-STOCKTAKE", "P-STOCKTAKE").first()).toEqual({ on_hand: 2 });
  });

  it("reports a repeated stocktake row and restores counted on-hand after sales", async () => {
    await database.prepare("UPDATE stores SET code=? WHERE tenant_id=? AND id=?").bind("S-STOCKTAKE", tenantId, "S-STOCKTAKE").run();
    await database.prepare("UPDATE stock_snapshots SET on_hand=3 WHERE tenant_id=? AND store_id=? AND product_id=?").bind(tenantId, "S-STOCKTAKE", "P-STOCKTAKE").run();
    const transactionId = crypto.randomUUID();
    const csv = "JAN,店舗,実在庫数,棚卸日\n4900000000001,S-STOCKTAKE,2,2026-12-28";
    const init = { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ kind: "stocktake", csv, mapping: { jan: "JAN", store: "店舗", countedQuantity: "実在庫数", countedOn: "棚卸日" } }) } satisfies RequestInit;
    const first = await worker.fetch(request("/api/imports", init), { ...env, DB: database, ASSETS: { fetch: async () => new Response() } });
    const salesCsv = `取引明細ID,取引日時,店舗コード,商品コード,商品名,部門名,数量,販売単価,値引き後計\n${transactionId},2026/12/29 09:00:00,S-STOCKTAKE,4900000000001,Test product,book,1,100,100`;
    await worker.fetch(request("/api/imports", { method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ csv: salesCsv }) }), { ...env, DB: database, ASSETS: { fetch: async () => new Response() } });
    const second = await worker.fetch(request("/api/imports", init), { ...env, DB: database, ASSETS: { fetch: async () => new Response() } });
    expect(await first.json()).toMatchObject({ inserted: 1 });
    expect(await second.json()).toEqual({ inserted: 0, duplicates: 1, rejected: [] });
    expect(await database.prepare("SELECT COUNT(*) AS count FROM stock_counts WHERE tenant_id=? AND store_id=? AND product_id=? AND counted_on=?").bind(tenantId, "S-STOCKTAKE", "P-STOCKTAKE", "2026-12-28").first()).toEqual({ count: 1 });
    expect(await database.prepare("SELECT on_hand FROM stock_snapshots WHERE tenant_id=? AND store_id=? AND product_id=?").bind(tenantId, "S-STOCKTAKE", "P-STOCKTAKE").first()).toEqual({ on_hand: 2 });
  });
});
