import { env } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { D1Deps } from "../adapter/d1";
import { importSalesAndPurchases } from "../usecases/salesImport";

type MigrationMap = Record<string, string>;
type SalesRow = { store_id: string; product_id: string; sold_on: string; quantity: number; tenant_id: string };
type MonthlySnapshot = { store_id: string; product_id: string; tenant_id: string; month: string; total: number; row_count: number; days: string };

declare global { interface ImportMeta { glob: (pattern: string, options: { query: string; import: "default"; eager: true }) => MigrationMap } }

const migrations = import.meta.glob("../../../migrations/*.sql", { query: "?raw", import: "default", eager: true });
const migration0012Files = import.meta.glob("../../../migrations/0012_sales_daily_weekday_spread.sql", { query: "?raw", import: "default", eager: true });
const migration0012 = migration0012Files["../../../migrations/0012_sales_daily_weekday_spread.sql"] ?? "";
const migration0013 = migrations["../../../migrations/0013_net_trend.sql"] ?? "";
const migration0014 = migrations["../../../migrations/0014_sales_product_year_aggregate.sql"] ?? "";
const migration0015 = migrations["../../../migrations/0015_sales_read_model.sql"] ?? "";
const migration0016 = migrations["../../../migrations/0016_purchase_costs.sql"] ?? "";
const migration0019StockMovements = migrations["../../../migrations/0019_stock_movements.sql"] ?? "";
const migration0020 = migrations["../../../migrations/0029_sales_month_days.sql"] ?? "";
const migration0021 = migrations["../../../migrations/0030_sales_daily_amount.sql"] ?? "";
const migration0032 = migrations["../../../migrations/0032_sales_product_year_weeks.sql"] ?? "";
const tenantId = "T-SAMPLE";
const database = env.DB;

const applyMigration = async (sql: string) => {
  const statements = sql.split(";").map((value) => value.trim()).filter(Boolean);
  for (let index = 0; index < statements.length; index += 50) {
    await database.batch(statements.slice(index, index + 50).map((statement) => database.prepare(statement)));
  }
};
const applySalesDailyAmountMigration = async () => {
  const amountColumn = await database.prepare("SELECT name FROM pragma_table_info('sales_daily') WHERE name='amount'").first<{ name: string }>();
  if (!amountColumn) await applyMigration(migration0021);
};

const snapshotSales = async (): Promise<MonthlySnapshot[]> => (await database.prepare(`
  SELECT store_id, product_id, tenant_id, substr(sold_on, 1, 7) AS month,
    SUM(quantity) AS total, COUNT(*) AS row_count, GROUP_CONCAT(sold_on, ',') AS days
  FROM sales_daily GROUP BY store_id, product_id, tenant_id, substr(sold_on, 1, 7)
`).all<MonthlySnapshot>()).results;
const snapshotSalesRows = async (table = "sales_daily"): Promise<SalesRow[]> => (await database.prepare(`SELECT store_id, product_id, sold_on, quantity, tenant_id FROM ${table} ORDER BY rowid`).all<SalesRow>()).results;

describe("sales_daily weekday spread migration", () => {
  beforeAll(async () => {
    const baseMigrations = Object.entries(migrations)
      .filter(([path]) => /\/00(?:0[1-9]|1[01])_[^/]+\.sql$/.test(path))
      .sort(([left], [right]) => left.localeCompare(right));
    for (const [, sql] of baseMigrations) await applyMigration(sql);

    await database.prepare("INSERT INTO sales_daily(store_id, product_id, sold_on, quantity, tenant_id) VALUES(?,?,?,?,?)")
      .bind("S-TEST", "P-TEST-1", "2025-02-01", 10, tenantId).run();
    await database.prepare("INSERT INTO sales_daily(store_id, product_id, sold_on, quantity, tenant_id) VALUES(?,?,?,?,?)")
      .bind("S-TEST", "P-TEST-2", "2025-04-01", 37, tenantId).run();
    await database.prepare("INSERT INTO sales_daily(store_id, product_id, sold_on, quantity, tenant_id) VALUES(?,?,?,?,?)")
      .bind("S-TEST", "P-TEST-3", "2025-05-01", 100, tenantId).run();
    await database.prepare("INSERT INTO sales_daily(store_id, product_id, sold_on, quantity, tenant_id) VALUES(?,?,?,?,?)")
      .bind("S-TEST", "P-TEST-OCCUPIED", "2025-04-01", 10, tenantId).run();
    await database.prepare("INSERT INTO sales_daily(store_id, product_id, sold_on, quantity, tenant_id) VALUES(?,?,?,?,?)")
      .bind("S-TEST", "P-TEST-OCCUPIED", "2025-04-15", 4, tenantId).run();
  });

  it("keeps sales_daily byte-identical and creates weekday rows with exact monthly totals", async () => {
    const beforeRows = await snapshotSalesRows();
    const before = await snapshotSales();

    await applyMigration(migration0012);
    await applyMigration(migration0014);
    await applyMigration(migration0015);
    await applyMigration(migration0016);
    await applyMigration(migration0019StockMovements);
    await applyMigration(migration0020);
    await applySalesDailyAmountMigration();
    await applyMigration(migration0032);

    expect(await database.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='sales_daily_weekday'").first()).not.toBeNull();
    expect(await snapshotSalesRows()).toEqual(beforeRows);
    expect((await snapshotSalesRows()).length).toBe(beforeRows.length);
    for (const row of before.filter((candidate) => ["P-TEST-1", "P-TEST-2", "P-TEST-3"].includes(candidate.product_id))) {
      const weekdayTotal = await database.prepare("SELECT SUM(quantity) AS total FROM sales_daily_weekday WHERE store_id=? AND product_id=? AND tenant_id=? AND sold_on LIKE ?")
        .bind(row.store_id, row.product_id, row.tenant_id, `${row.month}-%`).first<{ total: number }>();
      expect(weekdayTotal?.total).toBe(row.total);
    }
  });

  it.each([
    { store: "S-TEST", product: "P-TEST-1", month: "2025-02", total: 10, expected: [1, 1, 0, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0, 1, 1, 1, 0, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0, 0] },
    { store: "S-TEST", product: "P-TEST-2", month: "2025-04", total: 37, expected: [1, 1, 1, 1, 2, 2, 1, 1, 1, 1, 1, 2, 2, 1, 1, 1, 1, 1, 2, 2, 1, 1, 1, 1, 1, 2, 1, 1, 1, 1] },
    { store: "S-TEST", product: "P-TEST-3", month: "2025-05", total: 100, expected: [3, 3, 4, 4, 3, 3, 3, 3, 3, 4, 4, 3, 3, 3, 3, 3, 4, 4, 3, 3, 3, 3, 3, 4, 4, 3, 3, 2, 2, 3, 4] },
  ])("uses largest remainder with the earlier day as the tie-break for $month total $total", async ({ store, product, month, total, expected }) => {
    const rows = (await database.prepare("SELECT quantity FROM sales_daily_weekday WHERE store_id=? AND product_id=? AND tenant_id=? AND sold_on LIKE ? ORDER BY sold_on")
      .bind(store, product, tenantId, `${month}-%`).all<{ quantity: number }>()).results;
    expect(rows.map((row: { quantity: number }) => row.quantity)).toEqual(expected);
    expect(rows.reduce((sum: number, row: { quantity: number }) => sum + row.quantity, 0)).toBe(total);
  });

  it("does not discard an imported row after the first day", async () => {
    const total = await database.prepare("SELECT SUM(quantity) AS total FROM sales_daily WHERE store_id=? AND product_id=? AND tenant_id=? AND sold_on LIKE ?")
      .bind("S-TEST", "P-TEST-OCCUPIED", tenantId, "2025-04-%").first<{ total: number }>();
    const occupied = await database.prepare("SELECT quantity FROM sales_daily WHERE store_id=? AND product_id=? AND tenant_id=? AND sold_on=?")
      .bind("S-TEST", "P-TEST-OCCUPIED", tenantId, "2025-04-15").first<{ quantity: number }>();
    expect(total?.total).toBe(14);
    expect(occupied?.quantity).toBeGreaterThanOrEqual(4);
    const weekdayOccupied = await database.prepare("SELECT quantity FROM sales_daily_weekday WHERE store_id=? AND product_id=? AND tenant_id=? AND sold_on=?")
      .bind("S-TEST", "P-TEST-OCCUPIED", tenantId, "2025-04-15").first<{ quantity: number }>();
    expect(weekdayOccupied?.quantity).toBe(4);
  });

  it("adds an imported sale to its own day in sales_daily and sales_daily_weekday and leaves every other row unchanged", async () => {
    await applyMigration(migration0013);
    await applyMigration(migration0014);
    await applyMigration(migration0015);
    await applyMigration(migration0016);
    await applyMigration(migration0019StockMovements);
    await applyMigration(migration0020);
    await applySalesDailyAmountMigration();
    await applyMigration(migration0032);
    const dailyRows = async (): Promise<SalesRow[]> => (await database.prepare("SELECT store_id,product_id,sold_on,quantity,tenant_id FROM sales_daily WHERE store_id=? AND product_id=? AND tenant_id=? ORDER BY sold_on")
      .bind("S-001", "P-001", tenantId).all<SalesRow>()).results;
    const weekdayQuantity = async () => (await database.prepare("SELECT quantity FROM sales_daily_weekday WHERE store_id=? AND product_id=? AND tenant_id=? AND sold_on=?")
      .bind("S-001", "P-001", tenantId, "2026-12-23").first<{ quantity: number }>())?.quantity ?? 0;
    const beforeDaily = await dailyRows();
    const beforeWeekday = await weekdayQuantity();
    const csv = [
      "取引明細ID,取引日時,店舗コード,商品コード,商品名,部門名,数量,販売単価,値引き後計",
      "TX-WEEKDAY-001,2026/12/23 09:30:00,S-001,9780000003218,サンプル商品A,本・コミック,2,1200,2400",
    ].join("\n");
    const result = await importSalesAndPurchases(new D1Deps(database, tenantId), new TextEncoder().encode(csv), "2026-12-23T00:00:00Z", undefined, true);
    expect(result.inserted).toBe(1);
    const afterDaily = await dailyRows();
    const isImportedDay = (row: SalesRow) => row.sold_on === "2026-12-23";
    expect(afterDaily.filter((row) => !isImportedDay(row))).toEqual(beforeDaily.filter((row) => !isImportedDay(row)));
    expect(afterDaily.find(isImportedDay)?.quantity).toBe((beforeDaily.find(isImportedDay)?.quantity ?? 0) + 2);
    expect(await weekdayQuantity()).toBe(beforeWeekday + 2);
  });
});
