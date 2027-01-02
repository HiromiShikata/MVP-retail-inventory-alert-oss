import { describe, expect, it } from "vitest";
import { D1TenantData } from "./tenantData";

class FakeStatement {
  params: unknown[] = [];
  constructor(readonly sql: string, private readonly prepared: string[]) {
    prepared.push(sql);
  }
  bind(...params: unknown[]) {
    this.params = params;
    return this;
  }
  async first() {
    return this.sql.includes("sqlite_master") ? { 1: 1 } : null;
  }
  async all() {
    return { results: [] };
  }
}

const createFakeDatabase = () => {
  const prepared: string[] = [];
  const executed: string[] = [];
  const db = {
    prepare: (sql: string) => new FakeStatement(sql, prepared),
    batch: async (statements: FakeStatement[]) => {
      executed.push(...statements.map(statement => statement.sql));
      return statements.map(() => ({ meta: { changes: 0 } }));
    },
  };
  return { db: db as unknown as D1Database, prepared, executed };
};

const deletedTenantScopedTable = (sql: string) => sql.match(/^DELETE FROM (\w+) WHERE tenant_id=\?$/)?.[1];

describe("D1TenantData tenant-scoped tables", () => {
  const tenantScopedTablesInMigrations = [
    "imported_lines",
    "org_units",
    "org_unit_settings",
    "product_sources",
    "purchase_cost_rebuilds",
    "purchase_costs",
    "purchase_receipts",
    "sales_daily_imports",
    "sales_daily_weekday",
    "sales_monthly_amount",
    "sales_product_month_days",
    "sales_product_year",
    "sales_product_year_summary",
    "sales_product_year_weeks",
    "stock_counts",
    "stock_daily",
    "stock_import_lines",
    "stock_movements",
  ];

  it("deletes every tenant-scoped table that the migrations create", async () => {
    const { db, executed } = createFakeDatabase();
    await new D1TenantData(db).deleteTenantData("T-A", "2026-12-01T00:00:00.000Z");
    const deleted = new Set(executed.map(deletedTenantScopedTable));
    expect(tenantScopedTablesInMigrations.filter(table => !deleted.has(table))).toEqual([]);
  });

  it("exports every tenant-scoped table that the migrations create", async () => {
    const { db, prepared } = createFakeDatabase();
    await new D1TenantData(db).exportTenantRows("T-A");
    expect(tenantScopedTablesInMigrations.filter(table => !prepared.includes(`SELECT * FROM ${table} WHERE tenant_id=?`))).toEqual([]);
  });
});
