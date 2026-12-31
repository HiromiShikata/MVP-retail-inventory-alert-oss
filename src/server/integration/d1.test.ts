import { env } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";

import migration1 from "../../../migrations/0001_init.sql?raw";
import migration2 from "../../../migrations/0002_seed.sql?raw";
import migration3 from "../../../migrations/0003_thresholds.sql?raw";
import migration4 from "../../../migrations/0004_voucher_store.sql?raw";
import migration5 from "../../../migrations/0005_market_price.sql?raw";
import migration6 from "../../../migrations/0006_return_deadline.sql?raw";
import migration7 from "../../../migrations/0007_auth.sql?raw";
import migration8 from "../../../migrations/0008_tenancy_roles_org.sql?raw";
import migration9 from "../../../migrations/0009_org_unit_settings.sql?raw";
import migration10 from "../../../migrations/0010_read_path_indexes.sql?raw";
import migration11 from "../../../migrations/0011_store_code_and_imported_lines.sql?raw";
import migration12 from "../../../migrations/0012_sales_daily_weekday_spread.sql?raw";
import migration13 from "../../../migrations/0014_sales_product_year_aggregate.sql?raw";
import migration14 from "../../../migrations/0015_sales_read_model.sql?raw";
import migration15 from "../../../migrations/0016_purchase_costs.sql?raw";
import migrationNetTrend from "../../../migrations/0013_net_trend.sql?raw";
import migration17 from "../../../migrations/0017_purchase_receipts.sql?raw";
import migration18 from "../../../migrations/0018_owner_and_role_bundles.sql?raw";
import migration19 from "../../../migrations/0019_stock_movements.sql?raw";
import migration20 from "../../../migrations/0020_sales_monthly_amount.sql?raw";
import migration22 from "../../../migrations/0022_stock_daily_and_stock_counts.sql?raw";
import migration23 from "../../../migrations/0023_stock_import_lines.sql?raw";
import migration24 from "../../../migrations/0024_order_display_number.sql?raw";
import migration26 from "../../../migrations/0026_audit_log_actor.sql?raw";

import { handleApi } from "../adapter/http/router";
import { D1AuthDeps } from "../adapter/d1/auth";
import { createDeps } from "../composition";
import { hashPassword } from "../domain/passwordHash";
import { hashSessionToken } from "../domain/session";
import { recomputeAlerts } from "../usecases/alerts";
import { findSessionUser } from "../usecases/auth";
import { buildUserUpsertSql } from "../../../scripts/user-upsert";
import { products, stores } from "../../domain/sampleData";
import worker from "../../worker/index";

type ImportMetaGlob = (pattern: string, options: { query: string; import: "default"; eager: true }) => Record<string, string>;
declare global { interface ImportMeta { glob: ImportMetaGlob } }
const applyMigration = async (database: D1Database, sql: string) => {
  const statements = sql.split(";").map((value) => value.trim()).filter(Boolean);
  const batchDatabase = database as D1Database & { batch(statements: D1PreparedStatement[]): Promise<unknown> };
  for (let index = 0; index < statements.length; index += 50) {
    await batchDatabase.batch(statements.slice(index, index + 50).map((statement) => database.prepare(statement)));
  }
};
const request = (path: string, init?: RequestInit) => {
  if (init?.body instanceof Uint8Array) return new Request(`https://test.local${path}`, { ...init, body: init.body.slice() });
  return new Request(`https://test.local${path}`, init);
};
const depsFor = () => createDeps({ ...env, DB: env.DB, ASSETS: { fetch: async () => new Response() } }, "T-SAMPLE");
const createVoucher = async () => {
  const response = await handleApi(request("/api/vouchers", { method: "POST", body: JSON.stringify({ supplier: "仕入先", type: "請求書", date: "2026-12-18", total: 200, storeId: "S-001", lines: [{ name: "商品", quantity: 2, unitPrice: 100 }] }), headers: { "content-type": "application/json" } }), depsFor());
  return await response.json() as { id: string };
};

describe("D1 backend integration", () => {
  const database = env.DB;

  beforeAll(async () => {

    await applyMigration(database, migration1);
    const seeded = await database.prepare("SELECT COUNT(*) count FROM products").first<{ count: number }>();
    if (!seeded?.count) await applyMigration(database, migration2);
    await applyMigration(database, migration3);
    const voucherStore = await database.prepare("SELECT name FROM pragma_table_info('vouchers') WHERE name='store_id'").first<{ name: string }>();
    if (!voucherStore) {
      await applyMigration(database, migration4);
    }
    const tradeTerm = await database.prepare("SELECT name FROM pragma_table_info('products') WHERE name='trade_term'").first<{ name: string }>();
    if (!tradeTerm) {
      await applyMigration(database, migration5);
    }
    const returnDeadline = await database.prepare("SELECT name FROM pragma_table_info('products') WHERE name='return_deadline'").first<{ name: string }>();
    if (!returnDeadline) {
      await applyMigration(database, migration6);
    }
    const usersTable = await database.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='users'").first<{ name: string }>();
    if (!usersTable) await applyMigration(database, migration7);
    await applyMigration(database, migration8);
    await applyMigration(database, migration9);
    await applyMigration(database, migration10);
    await applyMigration(database, migration11);
    await applyMigration(database, migration12);
    await applyMigration(database, migrationNetTrend);
    await applyMigration(database, migration13);
    await applyMigration(database, migration14);
    await applyMigration(database, migration15);
    await applyMigration(database, migration17);
    await applyMigration(database, migration18);
    await applyMigration(database, migration19);
    await applyMigration(database, migration20);
    await applyMigration(database, migration22);
    const displayNumberColumn = await database.prepare("SELECT name FROM pragma_table_info('orders') WHERE name='display_number'").first<{ name: string }>();
    await applyMigration(database, migration23);
    if (!displayNumberColumn) await applyMigration(database, migration24);
    await applyMigration(database, migration26);

  });

  it("CSV import then alerts reflect it", async () => {
    const deps = depsFor();
    const csv = `jan,store,date,quantity,onHand\n${products[0].jan},${stores[0].id},2026-12-18,1,1`;
    const response = await handleApi(request("/api/imports", { method: "POST", body: JSON.stringify({ kind: "sales", csv, mapping: { jan: "jan", store: "store", date: "date", quantity: "quantity", onHand: "onHand" } }), headers: { "content-type": "application/json" } }), deps);
    expect(response.status).toBe(200);
    expect((await (await handleApi(request("/api/alerts"), deps)).json() as unknown[]).length).toBeGreaterThan(0);
  });

  it("takes the receipt date only from delivery notes, never from invoices", async () => {
    await database.prepare("INSERT INTO orders(id,store_id,status,supplier,created_at,tenant_id) VALUES('O-INV','S-001','発注済み','テスト仕入先','2026-12-01','T-SAMPLE')").run();
    await database.prepare("INSERT INTO order_lines(order_id,product_id,quantity,unit_price) VALUES('O-INV','P-001',1,100)").run();
    await database.prepare("INSERT INTO vouchers(id,supplier,type,date,total,status,order_id,tenant_id) VALUES('V-INV','テスト仕入先','請求書','2026-12-03',100,'確定','O-INV','T-SAMPLE')").run();
    const row = (await depsFor().orderHistory.list()).find(history => history.supplier === "テスト仕入先" && history.productId === "P-001" && history.orderedAt === "2026-12-01");
    expect(row?.receivedOn).toBeNull();
  });

  it("derives alerts from sales history and order history without any threshold input", async () => {
    const deps = depsFor();
    const received = (await deps.orderHistory.list()).filter(row => row.receivedOn !== null);
    expect(received.length).toBeGreaterThan(0);
    expect(received.every(row => /^\d{4}-\d{2}-\d{2}$/.test(row.receivedOn ?? ""))).toBe(true);
    await recomputeAlerts(deps, new Date("2026-12-21T00:00:00Z"));
    const kinds = new Set((await deps.alerts.list("S-001")).map(alert => alert.kind));
    expect(kinds.size).toBeGreaterThan(0);
    expect([...kinds].every(kind => ["shortage-risk", "reorder-point-breach", "stagnation", "return-deadline", "price-drift"].includes(kind))).toBe(true);
  });

  it("returns twelve seeded monthly sales for P-001", async () => {
    const response = await handleApi(request("/api/products/P-001"), depsFor());
    const product = await response.json() as { monthlySales: number[] };
    const total = await database.prepare("SELECT COALESCE(SUM(quantity), 0) total FROM sales_daily WHERE product_id='P-001'").first<{ total: number }>();
    expect(product.monthlySales).toHaveLength(12);
    expect(product.monthlySales.reduce((sum, value) => sum + value, 0)).toBe(total?.total);
  });

  it("finds stockout days for daily imports even when sales fall on day one, without treating monthly totals as daily imports", async () => {
    const dailyStore = "S-STOCKOUT-DAILY";
    const dailyProduct = products[0].id;
    const dailySalesCsv = `jan,store,date,quantity\n${products[0].jan},${dailyStore},2026-11-01,10\n${products[0].jan},${dailyStore},2026-12-01,10`;
    const dailySales = await handleApi(request("/api/imports", { method: "POST", body: JSON.stringify({ kind: "sales", csv: dailySalesCsv, mapping: { jan: "jan", store: "store", date: "date", quantity: "quantity" } }), headers: { "content-type": "application/json" } }), depsFor());
    expect(dailySales.status).toBe(200);
    const dailyStock = await handleApi(request("/api/imports", { method: "POST", body: JSON.stringify({ kind: "stock", csv: `jan,store,date,onHand\n${products[0].jan},${dailyStore},2026-11-01,0\n${products[0].jan},${dailyStore},2026-11-02,0`, mapping: { jan: "jan", store: "store", date: "date", onHand: "onHand" } }), headers: { "content-type": "application/json" } }), depsFor());
    expect(dailyStock.status).toBe(200);

    const stockoutDays = await depsFor().stockHistory.listStockoutDays();

    expect(stockoutDays).toContainEqual({ storeId: dailyStore, productId: dailyProduct, date: "2026-11-02" });
  });

  it("keeps monthly-total pairs unaffected by daily stockout rows", async () => {
    const monthlyStore = stores[1].id;
    const monthlyProduct = products[1].id;
    await database.batch([
      database.prepare("INSERT INTO sales_daily(store_id,product_id,sold_on,quantity,tenant_id) VALUES(?,?,?,?,?)").bind(monthlyStore, monthlyProduct, "2026-11-01", 10, "T-SAMPLE"),
      database.prepare("INSERT INTO sales_daily(store_id,product_id,sold_on,quantity,tenant_id) VALUES(?,?,?,?,?)").bind(monthlyStore, monthlyProduct, "2026-12-01", 10, "T-SAMPLE"),
    ]);
    const stock = await handleApi(request("/api/imports", { method: "POST", body: JSON.stringify({ kind: "stock", csv: `jan,store,date,onHand\n${products[1].jan},${stores[1].id},2026-11-01,0\n${products[1].jan},${stores[1].id},2026-11-02,0`, mapping: { jan: "jan", store: "store", date: "date", onHand: "onHand" } }), headers: { "content-type": "application/json" } }), depsFor());
    expect(stock.status).toBe(200);

    const stockoutDays = await depsFor().stockHistory.listStockoutDays();

    expect(stockoutDays.some((row) => row.storeId === monthlyStore && row.productId === monthlyProduct)).toBe(false);
  });

  it("order created from alert persists across a new deps instance with its lines", async () => {
    const response = await handleApi(request("/api/alerts/A-001/order", { method: "POST" }), depsFor());
    const order = await response.json() as { id: string; lines: { productId: string }[] };
    const persisted = await (await handleApi(request(`/api/orders/${order.id}`), depsFor())).json() as { lines: { productId: string }[] };
    expect(persisted.lines).toEqual(order.lines);
    expect(persisted.lines).toHaveLength(1);
  });

  it("numbers new orders after the largest order number of every tenant", async () => {
    const crossTenantOrderId = "O-950";
    await database.prepare("DELETE FROM orders WHERE id=?").bind(crossTenantOrderId).run();
    await database.prepare("INSERT INTO orders(id,store_id,status,supplier,created_at,tenant_id,display_number) VALUES(?,?,?,?,?,?,?)").bind(crossTenantOrderId, "S-001", "発注済み", "テスト仕入先", "2026-12-25", "T-OTHER", crossTenantOrderId).run();

    expect(await depsFor().orders.nextOrderNumber()).toBe(951);
  });

  it("voucher manual entry returns the same lines and total", async () => {
    const voucher = await createVoucher();
    const persisted = await (await handleApi(request(`/api/vouchers/${voucher.id}`), depsFor())).json() as { total: number; lines: unknown[] };
    expect(persisted).toMatchObject({ total: 200, lines: [{ name: "商品", quantity: 2, unitPrice: 100 }] });
  });

  it("voucher file upload above 1 MB returns 413", async () => {
    const voucher = await createVoucher();
    expect((await handleApi(request(`/api/vouchers/${voucher.id}/file`, { method: "POST", body: new Uint8Array(1024 * 1024 + 1), headers: { "content-type": "image/png" } }), depsFor())).status).toBe(413);
  });

  it("a file within the limit round-trips byte-identical", async () => {
    const voucher = await createVoucher();
    const body = new Uint8Array([1, 2, 3, 4]);
    expect((await handleApi(request(`/api/vouchers/${voucher.id}/file`, { method: "POST", body, headers: { "content-type": "image/png" } }), depsFor())).status).toBe(200);
    expect(new Uint8Array(await (await handleApi(request(`/api/vouchers/${voucher.id}/file`), depsFor())).arrayBuffer())).toEqual(body);
  });

  it("PATCH match persists", async () => {
    const voucher = await createVoucher();
    expect((await handleApi(request(`/api/vouchers/${voucher.id}/match`, { method: "PATCH", body: JSON.stringify({ orderId: "O-001" }), headers: { "content-type": "application/json" } }), depsFor())).status).toBe(200);
    expect((await (await handleApi(request(`/api/vouchers/${voucher.id}`), depsFor())).json() as { orderId: string }).orderId).toBe("O-001");
  });

  it("POST confirm persists 確定", async () => {
    const voucher = await createVoucher();
    expect((await handleApi(request(`/api/vouchers/${voucher.id}/confirm`, { method: "POST" }), depsFor())).status).toBe(200);
    expect((await (await handleApi(request(`/api/vouchers/${voucher.id}`), depsFor())).json() as { status: string }).status).toBe("確定");
  });

  it("price change persists and appears in product history", async () => {
    const deps = depsFor();
    expect((await handleApi(request("/api/products/P-001/price", { method: "PATCH", body: JSON.stringify({ price: 7777 }), headers: { "content-type": "application/json" } }), deps)).status).toBe(200);
    const product = await (await handleApi(request("/api/products/P-001"), depsFor())).json() as { price: number; history: { price: number }[] };
    expect(product.price).toBe(7777);
    expect(product.history.at(-1)?.price).toBe(7777);
  });

  it("worker without a session returns 401 for API alerts", async () => {
    const response = await worker.fetch(request("/api/alerts"), { ...env, DB: database, ASSETS: { fetch: async () => new Response() } });
    expect(response.status).toBe(401);
  });

  it("logs in through the worker, accesses alerts, and rejects the cookie after logout", async () => {
    const passwordHash = await hashPassword("integration-secret");
    await database.prepare(buildUserUpsertSql("integration-staff", "統合担当者", passwordHash, "owner", "T-SAMPLE", ["OU-T-SAMPLE"])).run();
    const environment = { ...env, DB: database, ASSETS: { fetch: async () => new Response() } };
    const login = await worker.fetch(request("/api/auth/login", { method: "POST", body: JSON.stringify({ userId: "integration-staff", password: "integration-secret" }), headers: { "content-type": "application/json" } }), environment);
    expect(login.status).toBe(200);
    const cookie = login.headers.get("set-cookie")!.split(";")[0];
    expect((await worker.fetch(request("/api/alerts", { headers: { cookie } }), environment)).status).toBe(200);
    const logout = await worker.fetch(request("/api/auth/logout", { method: "POST", headers: { cookie } }), environment);
    expect(logout.status).toBe(200);
    expect((await worker.fetch(request("/api/alerts", { headers: { cookie } }), environment)).status).toBe(401);
  });

  it("rejects expired D1 sessions and accepts unexpired sessions", async () => {
    const passwordHash = await hashPassword("d1-session-secret");
    await database.prepare(buildUserUpsertSql("d1-session-user", "D1担当者", passwordHash, "owner", "T-SAMPLE", ["OU-T-SAMPLE"])).run();
    const auth = new D1AuthDeps(database);
    const expiredToken = "expired-d1-token";
    const liveToken = "live-d1-token";
    await auth.sessions.create(await hashSessionToken(expiredToken), { userId: "d1-session-user", expiresAt: "2026-12-19T23:59:59.000Z" });
    await auth.sessions.create(await hashSessionToken(liveToken), { userId: "d1-session-user", expiresAt: "2026-12-21T00:00:00.000Z" });
    expect(await findSessionUser(auth, expiredToken, new Date("2026-12-20T00:00:00.000Z"))).toBeNull();
    expect(await findSessionUser(auth, liveToken, new Date("2026-12-20T00:00:00.000Z"))).toEqual({ userId: "d1-session-user" });
  });

  it("persists user upserts and clears disabled_at when re-enabled", async () => {
    const auth = new D1AuthDeps(database);
    await auth.users.upsert({ id: "d1-upsert-user", displayName: "停止中", passwordHash: "hash-one", disabled: true });
    expect(await database.prepare("SELECT display_name, password_hash, disabled_at IS NOT NULL AS disabled FROM users WHERE id=?").bind("d1-upsert-user").first()).toEqual({ display_name: "停止中", password_hash: "hash-one", disabled: 1 });
    await auth.users.upsert({ id: "d1-upsert-user", displayName: "再開", passwordHash: "hash-two", disabled: false });
    expect(await database.prepare("SELECT display_name, password_hash, disabled_at IS NULL AS enabled FROM users WHERE id=?").bind("d1-upsert-user").first()).toEqual({ display_name: "再開", password_hash: "hash-two", enabled: 1 });
  });

  it("backfills pre-deploy stock_daily rows into stock_import_lines when migration 0023 is reapplied", async () => {
    const tenantId = "T-STOCK-BACKFILL-ACCEPTANCE";
    const rows = [
      [tenantId, "S-STOCK-BACKFILL-A", "P-STOCK-BACKFILL-A", "2026-12-20", 11],
      [tenantId, "S-STOCK-BACKFILL-A", "P-STOCK-BACKFILL-A", "2026-12-21", 9],
      [tenantId, "S-STOCK-BACKFILL-B", "P-STOCK-BACKFILL-B", "2026-12-20", 4],
      [tenantId, "S-STOCK-BACKFILL-B", "P-STOCK-BACKFILL-C", "2026-12-22", 7],
    ] as const;
    await database.batch([
      database.prepare("DELETE FROM stock_import_lines WHERE tenant_id=?").bind(tenantId),
      database.prepare("DELETE FROM stock_daily WHERE tenant_id=?").bind(tenantId),
    ]);
    await database.batch(rows.map(([rowTenantId, storeId, productId, stockDate, onHand]) => database.prepare("INSERT INTO stock_daily(tenant_id,store_id,product_id,stock_date,on_hand) VALUES(?,?,?,?,?)").bind(rowTenantId, storeId, productId, stockDate, onHand)));

    await applyMigration(database, migration23);

    expect((await database.prepare("SELECT tenant_id,store_id,product_id,as_of,on_hand,in_transit,on_order FROM stock_import_lines WHERE tenant_id=? ORDER BY store_id,product_id,as_of").bind(tenantId).all()).results).toEqual([
      { tenant_id: tenantId, store_id: "S-STOCK-BACKFILL-A", product_id: "P-STOCK-BACKFILL-A", as_of: "2026-12-20", on_hand: 11, in_transit: 0, on_order: 0 },
      { tenant_id: tenantId, store_id: "S-STOCK-BACKFILL-A", product_id: "P-STOCK-BACKFILL-A", as_of: "2026-12-21", on_hand: 9, in_transit: 0, on_order: 0 },
      { tenant_id: tenantId, store_id: "S-STOCK-BACKFILL-B", product_id: "P-STOCK-BACKFILL-B", as_of: "2026-12-20", on_hand: 4, in_transit: 0, on_order: 0 },
      { tenant_id: tenantId, store_id: "S-STOCK-BACKFILL-B", product_id: "P-STOCK-BACKFILL-C", as_of: "2026-12-22", on_hand: 7, in_transit: 0, on_order: 0 },
    ]);
  });
});

describe("D1 pre-deployment stock import duplicate behavior", () => {
  const database = env.DB;
  const request = (path: string, init?: RequestInit) => new Request(`https://test.local${path}`, init);

  const seedStockFixture = async (tenantId: string, storeId: string, productId: string, dailyRows: [string, number][], snapshot: [number, string], snapshotTransitAndOrder: [number, number] = [0, 0]) => {
    await database.batch([
      database.prepare("DELETE FROM stock_import_lines WHERE tenant_id=?").bind(tenantId),
      database.prepare("DELETE FROM stock_daily WHERE tenant_id=?").bind(tenantId),
      database.prepare("DELETE FROM stock_snapshots WHERE tenant_id=?").bind(tenantId),
      database.prepare("DELETE FROM products WHERE tenant_id=?").bind(tenantId),
      database.prepare("DELETE FROM stores WHERE tenant_id=?").bind(tenantId),
      database.prepare("DELETE FROM tenants WHERE id=?").bind(tenantId),
    ]);
    await database.prepare("INSERT INTO tenants(id,name,created_at) VALUES(?,?,?)").bind(tenantId, tenantId, "2026-12-25").run();
    await database.prepare("INSERT INTO stores(id,name,tenant_id) VALUES(?,?,?)").bind(storeId, storeId, tenantId).run();
    await database.prepare("INSERT INTO products(id,name,code,jan,department,condition,price,lead_time_days,safety_stock,target_stock,tenant_id) VALUES(?,?,?,?,?,?,?,?,?,?,?)").bind(productId, productId, `C-${productId}`, "4900000000001", "book", "new", 100, 7, 2, 10, tenantId).run();
    if (dailyRows.length) await database.batch(dailyRows.map(([stockDate, onHand]) => database.prepare("INSERT INTO stock_daily(tenant_id,store_id,product_id,stock_date,on_hand) VALUES(?,?,?,?,?)").bind(tenantId, storeId, productId, stockDate, onHand)));
    await database.prepare("INSERT INTO stock_snapshots(store_id,product_id,on_hand,in_transit,on_order,as_of,tenant_id) VALUES(?,?,?,?,?,?,?)").bind(storeId, productId, snapshot[0], snapshotTransitAndOrder[0], snapshotTransitAndOrder[1], snapshot[1], tenantId).run();
    await applyMigration(database, migration23);
  };

  const importStock = (tenantId: string, csv: string) => handleApi(request("/api/imports", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind: "stock", csv, mapping: { jan: "JAN", store: "店舗", date: "日付", onHand: "在庫数", inTransit: "入荷予定", onOrder: "発注残" } }) }), createDeps({ ...env, DB: database, ASSETS: { fetch: async () => new Response() } }, tenantId));

  it("counts backfilled older and current snapshot rows as duplicates with non-zero in-transit and on-order", async () => {
    const tenantId = "T-D1-BACKFILLED-NONZERO-DUPLICATES";
    const storeId = "S-D1-BACKFILLED-NONZERO-DUPLICATES";
    const productId = "P-D1-BACKFILLED-NONZERO-DUPLICATES";
    await seedStockFixture(tenantId, storeId, productId, [["2026-12-20", 10], ["2026-12-21", 8]], [8, "2026-12-21"], [3, 2]);
    const csv = `JAN,店舗,日付,在庫数,入荷予定,発注残\n4900000000001,${storeId},2026/12/20,10,3,2\n4900000000001,${storeId},2026/12/21,8,3,2`;
    const beforeMovements = (await database.prepare("SELECT COUNT(*) AS count FROM stock_movements WHERE tenant_id=? AND store_id=? AND product_id=?").bind(tenantId, storeId, productId).first<{ count: number }>())?.count;
    const response = await importStock(tenantId, csv);

    expect(await response.json()).toEqual({ inserted: 0, duplicates: 2, rejected: [] });
    expect(await database.prepare("SELECT on_hand,as_of FROM stock_snapshots WHERE tenant_id=? AND store_id=? AND product_id=?").bind(tenantId, storeId, productId).first()).toEqual({ on_hand: 8, as_of: "2026-12-21" });
    expect((await database.prepare("SELECT COUNT(*) AS count FROM stock_movements WHERE tenant_id=? AND store_id=? AND product_id=?").bind(tenantId, storeId, productId).first<{ count: number }>())?.count).toBe(beforeMovements);
  });

  it("updates current snapshot in-transit and on-order when a backfilled row changes", async () => {
    const tenantId = "T-D1-BACKFILLED-CURRENT-CHANGED-TRANSIT";
    const storeId = "S-D1-BACKFILLED-CURRENT-CHANGED-TRANSIT";
    const productId = "P-D1-BACKFILLED-CURRENT-CHANGED-TRANSIT";
    await seedStockFixture(tenantId, storeId, productId, [["2026-12-21", 8]], [8, "2026-12-21"]);
    await database.prepare("UPDATE stock_snapshots SET in_transit=?,on_order=? WHERE tenant_id=? AND store_id=? AND product_id=?").bind(3, 2, tenantId, storeId, productId).run();
    const csv = `JAN,店舗,日付,在庫数,入荷予定,発注残\n4900000000001,${storeId},2026/12/21,8,5,1`;
    const response = await importStock(tenantId, csv);

    expect(await response.json()).toEqual({ inserted: 1, duplicates: 0, rejected: [] });
    expect(await database.prepare("SELECT on_hand,in_transit,on_order,as_of FROM stock_snapshots WHERE tenant_id=? AND store_id=? AND product_id=?").bind(tenantId, storeId, productId).first()).toEqual({ on_hand: 8, in_transit: 5, on_order: 1, as_of: "2026-12-21" });
  });

  it("inserts a genuinely new stock row", async () => {
    const tenantId = "T-D1-NEW-STOCK-ROW";
    const storeId = "S-D1-NEW-STOCK-ROW";
    const productId = "P-D1-NEW-STOCK-ROW";
    await seedStockFixture(tenantId, storeId, productId, [], [0, "2026-12-20"]);
    await database.prepare("DELETE FROM stock_import_lines WHERE tenant_id=?").bind(tenantId).run();
    const csv = `JAN,店舗,日付,在庫数,入荷予定,発注残\n4900000000001,${storeId},2026/12/22,6,3,2`;
    const response = await importStock(tenantId, csv);

    expect(await response.json()).toEqual({ inserted: 1, duplicates: 0, rejected: [] });
    expect(await database.prepare("SELECT on_hand FROM stock_daily WHERE tenant_id=? AND store_id=? AND product_id=? AND stock_date=?").bind(tenantId, storeId, productId, "2026-12-22").first()).toEqual({ on_hand: 6 });
  });
});
