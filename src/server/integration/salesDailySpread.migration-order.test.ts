import { env } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";

type MigrationMap = Record<string, string>;
type SalesRow = { store_id: string; product_id: string; sold_on: string; quantity: number; tenant_id: string };

declare global {
  interface ImportMeta {
    glob: (pattern: string, options: { query: string; import: "default"; eager: true }) => MigrationMap;
  }
}

const migrations = import.meta.glob("../../../migrations/*.sql", { query: "?raw", import: "default", eager: true });
const database = env.DB;

const applyMigration = async (sql: string) => {
  const statements = sql.split(";").map((value) => value.trim()).filter(Boolean);
  for (let index = 0; index < statements.length; index += 50) {
    await database.batch(statements.slice(index, index + 50).map((statement) => database.prepare(statement)));
  }
};

const orderedMigrations = () => Object.entries(migrations).sort(([left], [right]) => left.localeCompare(right));

const salesRows = async (tenantId: string, productId: string): Promise<SalesRow[]> =>
  (await database.prepare("SELECT store_id,product_id,sold_on,quantity,tenant_id FROM sales_daily WHERE tenant_id=? AND product_id=? ORDER BY sold_on")
    .bind(tenantId, productId).all<SalesRow>()).results;

const weekdayRows = async (tenantId: string, productId: string, month?: string): Promise<SalesRow[]> =>
  (await database.prepare(`SELECT store_id,product_id,sold_on,quantity,tenant_id FROM sales_daily_weekday WHERE tenant_id=? AND product_id=?${month ? " AND sold_on LIKE ?" : ""} ORDER BY sold_on`)
    .bind(...(month ? [tenantId, productId, `${month}-%`] : [tenantId, productId])).all<SalesRow>()).results;

const insertSalesRow = async (tenantId: string, productId: string, soldOn: string, quantity: number) => {
  await database.prepare("INSERT INTO sales_daily(store_id,product_id,sold_on,quantity,tenant_id) VALUES(?,?,?,?,?)")
    .bind(`store-${tenantId}`, productId, soldOn, quantity, tenantId).run();
};

describe("sales_daily migration ordering", () => {
  beforeAll(async () => {
    for (const [path, sql] of orderedMigrations()) {
      await applyMigration(sql);
      if (path.endsWith("0011_store_code_and_imported_lines.sql")) {
        await insertSalesRow("T-IMPORTED-IMPORT", "P-IMPORTED-IMPORT", "2026-12-01", 10);
        await database.prepare("INSERT INTO imports(id,kind,inserted,tenant_id) VALUES(?,?,?,?)")
          .bind("import-sales", "daily-sales-csv", 1, "T-IMPORTED-IMPORT").run();
        await insertSalesRow("T-IMPORTED-LINES", "P-IMPORTED-LINES", "2026-11-01", 7);
        await database.prepare("INSERT INTO imported_lines(tenant_id,source_key,format,imported_at) VALUES(?,?,?,?)")
          .bind("T-IMPORTED-LINES", "sales-line", "smaregi-sales", "2026-11-01T00:00:00Z").run();
        await insertSalesRow("T-PURCHASE-ONLY", "P-PURCHASE-ONLY", "2026-10-01", 11);
        await database.prepare("INSERT INTO imports(id,kind,inserted,tenant_id) VALUES(?,?,?,?)")
          .bind("import-purchase", "purchase-stock", 1, "T-PURCHASE-ONLY").run();
        await insertSalesRow("T-STOCKTAKE-ONLY", "P-STOCKTAKE-ONLY", "2026-09-01", 13);
        await database.prepare("INSERT INTO imports(id,kind,inserted,tenant_id) VALUES(?,?,?,?)")
          .bind("import-stocktake", "stocktake", 1, "T-STOCKTAKE-ONLY").run();
      }
    }
  });

  it("keeps imported first-day sales on that day and does not invent other days", async () => {
    for (const [tenantId, productId, soldOn, quantity] of [
      ["T-IMPORTED-IMPORT", "P-IMPORTED-IMPORT", "2026-12-01", 10],
      ["T-IMPORTED-LINES", "P-IMPORTED-LINES", "2026-11-01", 7],
    ] as const) {
      expect(await salesRows(tenantId, productId)).toEqual([
        { store_id: `store-${tenantId}`, product_id: productId, sold_on: soldOn, quantity, tenant_id: tenantId },
      ]);
      expect(await weekdayRows(tenantId, productId)).toEqual([
        { store_id: `store-${tenantId}`, product_id: productId, sold_on: soldOn, quantity, tenant_id: tenantId },
      ]);
    }
  });

  it("spreads first-day rows without sales imports and keeps each monthly total exact", async () => {
    for (const [tenantId, productId, month, days] of [
      ["T-PURCHASE-ONLY", "P-PURCHASE-ONLY", "2026-10", 31],
      ["T-STOCKTAKE-ONLY", "P-STOCKTAKE-ONLY", "2026-09", 30],
      ["T-SAMPLE", "P-001", "2026-12", 31],
    ] as const) {
      const monthlyRows = (await salesRows(tenantId, productId)).filter((row) => row.sold_on.startsWith(`${month}-`));
      const rows = await weekdayRows(tenantId, productId, month);
      expect(rows).toHaveLength(new Set(monthlyRows.map((row) => row.store_id)).size * days);
      expect(rows.every((row) => row.sold_on.startsWith(`${month}-`))).toBe(true);
      expect(rows.reduce((total, row) => total + row.quantity, 0)).toBe(monthlyRows.reduce((total, row) => total + row.quantity, 0));
    }
  });

  it("does not change rows when the new migrations are applied after 0012", async () => {
    const tenantId = "T-ALREADY-0012";
    const productId = "P-ALREADY-0012";
    await insertSalesRow(tenantId, productId, "2026-08-01", 9);
    await database.prepare("INSERT INTO imports(id,kind,inserted,tenant_id) VALUES(?,?,?,?)")
      .bind("import-already-0012", "sales", 1, tenantId).run();
    await database.prepare("INSERT INTO imported_lines(tenant_id,source_key,format,imported_at) VALUES(?,?,?,?)")
      .bind(tenantId, "sales-line-already-0012", "smaregi-sales", "2026-08-01T00:00:00Z").run();
    await database.prepare("INSERT INTO sales_daily_weekday(store_id,product_id,sold_on,quantity,tenant_id) VALUES(?,?,?,?,?)")
      .bind(`store-${tenantId}`, productId, "2026-08-01", 1, tenantId).run();
    const beforeDaily = await salesRows(tenantId, productId);
    const beforeWeekday = await weekdayRows(tenantId, productId);
    const migration0011a = migrations[Object.keys(migrations).find((path) => path.endsWith("0011a_sales_daily_hold_imported_first_day.sql")) ?? ""];
    const migration0012a = migrations[Object.keys(migrations).find((path) => path.endsWith("0012a_sales_daily_restore_imported_first_day.sql")) ?? ""];
    if (migration0011a) await applyMigration(migration0011a);
    if (migration0012a) await applyMigration(migration0012a);
    expect(await salesRows(tenantId, productId)).toEqual(beforeDaily);
    expect(await weekdayRows(tenantId, productId)).toEqual(beforeWeekday);
  });
});
