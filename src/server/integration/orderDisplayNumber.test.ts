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
import migrationNetTrend from "../../../migrations/0013_net_trend.sql?raw";
import migration14 from "../../../migrations/0014_sales_product_year_aggregate.sql?raw";
import migration15 from "../../../migrations/0015_sales_read_model.sql?raw";
import migration16 from "../../../migrations/0016_purchase_costs.sql?raw";
import migration17 from "../../../migrations/0017_purchase_receipts.sql?raw";
import migration18 from "../../../migrations/0018_owner_and_role_bundles.sql?raw";
import migration19 from "../../../migrations/0019_stock_movements.sql?raw";
import migration20 from "../../../migrations/0020_sales_monthly_amount.sql?raw";
import migration22 from "../../../migrations/0022_stock_daily_and_stock_counts.sql?raw";
import migration23 from "../../../migrations/0023_stock_import_lines.sql?raw";
import migration24 from "../../../migrations/0024_order_display_number.sql?raw";
import migration32 from "../../../migrations/0032_sales_product_year_weeks.sql?raw";

import { createDeps } from "../composition";

const applyMigration = async (database: D1Database, sql: string) => {
  const statements = sql.split(";").map((value) => value.trim()).filter(Boolean);
  const batchDatabase = database as D1Database & { batch(statements: D1PreparedStatement[]): Promise<unknown> };
  for (let index = 0; index < statements.length; index += 50) {
    await batchDatabase.batch(statements.slice(index, index + 50).map((statement) => database.prepare(statement)));
  }
};

const applyMigrationsThroughStockImportLines = async (database: D1Database) => {
  for (const sql of [
    migration1,
    migration2,
    migration3,
    migration4,
    migration5,
    migration6,
    migration7,
    migration8,
    migration9,
    migration10,
    migration11,
    migration12,
    migrationNetTrend,
    migration14,
    migration15,
    migration16,
    migration17,
    migration18,
    migration19,
    migration20,
    migration22,
    migration23,
  ]) {
    await applyMigration(database, sql);
  }
};

const depsFor = () => createDeps({ DB: env.DB, ASSETS: { fetch: async () => new Response() } }, "T-SAMPLE");

const insertLegacyOrder = (database: D1Database, id: string, tenantId: string) =>
  database
    .prepare("INSERT INTO orders(id,store_id,status,supplier,created_at,tenant_id) VALUES(?,?,?,?,?,?)")
    .bind(id, "S-001", "発注済み", "テスト仕入先", "2026-12-20", tenantId);

const legacyRankWithinTenantOf = async (database: D1Database, id: string, tenantId: string) => {
  const rows = await database.prepare("SELECT id FROM orders WHERE display_number IS NULL AND tenant_id=? ORDER BY rowid").bind(tenantId).all<{ id: string }>();
  return rows.results.findIndex((row) => row.id === id) + 1;
};

describe("order display number migration and reads", () => {
  const database = env.DB;

  beforeAll(async () => {
    await applyMigrationsThroughStockImportLines(database);
    await applyMigration(database, migration32);
  });

  it("adds display_number without rewriting any existing order row", async () => {
    await insertLegacyOrder(database, "3f2a9c1e-7b4d-4e8a-9c2f-1a2b3c4d5e6f", "T-SAMPLE").run();
    const orderColumns = "SELECT id,store_id,status,supplier,created_at,tenant_id FROM orders ORDER BY rowid";
    const before = (await database.prepare(orderColumns).all()).results;

    await applyMigration(database, migration24);

    expect((await database.prepare(orderColumns).all()).results).toEqual(before);
    expect(await database.prepare("SELECT COUNT(*) AS count FROM orders WHERE display_number IS NOT NULL").first<{ count: number }>()).toEqual({ count: 0 });
  });

  it("shows every legacy row as O-### ranked by rowid within its own tenant", async () => {
    const otherTenantLegacyId = "legacy-other-tenant-uuid";
    const sampleLegacyId = "legacy-sample-uuid";
    await database.batch([
      insertLegacyOrder(database, otherTenantLegacyId, "T-OTHER"),
      insertLegacyOrder(database, sampleLegacyId, "T-SAMPLE"),
    ]);
    const rank = await legacyRankWithinTenantOf(database, sampleLegacyId, "T-SAMPLE");

    const rows = await depsFor().orders.list();

    expect(rows.find((row) => row.id === sampleLegacyId)?.displayNumber).toBe(`O-${String(rank).padStart(3, "0")}`);
    expect(rows.every((row) => /^O-\d{3}$/.test(row.displayNumber ?? ""))).toBe(true);
  });

  it("numbers the next order after every legacy row in the table", async () => {
    await database.batch(
      ["legacy-numbering-1-uuid", "legacy-numbering-2-uuid", "legacy-numbering-3-uuid", "legacy-numbering-4-uuid", "legacy-numbering-5-uuid"].map((id, index) =>
        insertLegacyOrder(database, id, index % 2 === 0 ? "T-OTHER" : "T-SAMPLE"),
      ),
    );
    const legacyCount = await database.prepare("SELECT COUNT(*) AS count FROM orders WHERE display_number IS NULL").first<{ count: number }>();

    expect(await depsFor().orders.nextOrderNumber()).toBe((legacyCount?.count ?? 0) + 1);
  });
});
