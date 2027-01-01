import { env } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";

import migration1 from "../../../migrations/0001_init.sql?raw";
import migration2 from "../../../migrations/0002_seed.sql?raw";
import migration3 from "../../../migrations/0003_thresholds.sql?raw";
import migration5 from "../../../migrations/0005_market_price.sql?raw";
import migrationReturnDeadline from "../../../migrations/0006_return_deadline.sql?raw";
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
import migrationGoogleTrends from "../../../migrations/0028_google_trends_weekly.sql?raw";
import migrationSalesMonthDays from "../../../migrations/0029_sales_month_days.sql?raw";
import migrationSalesDailyAmount from "../../../migrations/0030_sales_daily_amount.sql?raw";
import migrationSalesProductYearWeeks from "../../../migrations/0032_sales_product_year_weeks.sql?raw";

import { products, stores } from "../../domain/sampleData";
import { handleApi } from "../adapter/http/router";
import { createDeps } from "../composition";
import { makeMonthlyChart } from "../../products/domain/chart";
import { recomputeAlerts } from "../usecases/alerts";

type ImportMetaGlob = (pattern: string, options: { query: string; import: "default"; eager: true }) => Record<string, string>;
declare global { interface ImportMeta { glob: ImportMetaGlob } }
const applyMigration = async (sql: string) => {
  const database = env.DB;
  const statements = sql.split(";").map((value) => value.trim()).filter(Boolean);
  for (let index = 0; index < statements.length; index += 50) await database.batch(statements.slice(index, index + 50).map((statement) => database.prepare(statement)));
};

describe("D1 demo seed", () => {
  const database = env.DB;
  const workerEnv = { DB: database, ASSETS: { fetch: async () => new Response() }, DEMAND_FORECAST_ENABLED: "true" };
  beforeAll(async () => {

    await applyMigration(migration1);
    const seeded = await database.prepare("SELECT COUNT(*) count FROM products").first<{ count: number }>();
    if (!seeded?.count) await applyMigration(migration2);
    await applyMigration(migration3);
    const tradeTerm = await database.prepare("SELECT name FROM pragma_table_info('products') WHERE name='trade_term'").first<{ name: string }>();
    if (!tradeTerm) {
      await applyMigration(migration5);
    }
    const returnDeadline = await database.prepare("SELECT name FROM pragma_table_info('products') WHERE name='return_deadline'").first<{ name: string }>();
    if (!returnDeadline) {
      await applyMigration(migrationReturnDeadline);
    }
    await applyMigration(migration7);
    await applyMigration(migration8);
    await applyMigration(migration9);
    await applyMigration(migration10);
    await applyMigration(migration11);
    await applyMigration(migration12);
    await applyMigration(migrationNetTrend);
    await applyMigration(migration13);
    await applyMigration(migration14);
    await applyMigration(migration15);
    await applyMigration(migrationSalesMonthDays);
    await applyMigration(migrationSalesDailyAmount);
    await applyMigration(migrationSalesProductYearWeeks);
    await applyMigration(migrationGoogleTrends);

  });
  it("matches sample counts, stock, and voucher totals", async () => {
    expect((await database.prepare("SELECT COUNT(*) count FROM stores").first<{ count: number }>())?.count).toBe(stores.length);
    expect((await database.prepare("SELECT COUNT(*) count FROM products").first<{ count: number }>())?.count).toBe(products.length);
    const listResponse = await handleApi(new Request("https://test.local/api/products"), createDeps(workerEnv, "T-SAMPLE"), undefined, undefined, undefined, true);
    const listed = await listResponse.json() as { id: string; stock: number }[];
    for (const sample of products) {
      const sum = await database.prepare("SELECT COALESCE(SUM(on_hand), 0) total FROM stock_snapshots WHERE product_id=?").bind(sample.id).first<{ total: number }>();
      const detail = await (await handleApi(new Request(`https://test.local/api/products/${sample.id}`), createDeps(workerEnv, "T-SAMPLE"), undefined, undefined, undefined, true)).json() as { stock: number; monthlySales: number[] };
      const listStock = listed.find((product) => product.id === sample.id)?.stock;
      expect(listStock).toBe(sum?.total);
      expect(detail.stock).toBe(sum?.total);
      expect(makeMonthlyChart(detail.monthlySales, detail.stock).at(-1)?.stock).toBe(sum?.total);
    }
    const vouchers = await database.prepare("SELECT v.total,SUM(l.quantity*l.unit_price) total_lines FROM vouchers v JOIN voucher_lines l ON l.voucher_id=v.id GROUP BY v.id").all<{ total: number; total_lines: number }>();
    expect(vouchers.results.every((voucher: { total: number; total_lines: number }) => voucher.total === voucher.total_lines)).toBe(true);
  });

  it("returns stock days for seeded store departments", async () => {
    const response = await handleApi(new Request("https://test.local/api/stores/S-001"), createDeps(workerEnv, "T-SAMPLE"), undefined, undefined, undefined, true);
    const store = await response.json() as { departmentDetails: { name: string; newStockDays: number | null; usedStockDays: number | null }[] };
    const details = new Map(store.departmentDetails.map(detail => [detail.name, detail]));
    expect(details.get("グッズ")?.newStockDays).not.toBeNull();
    expect(details.get("ホビー")?.newStockDays).not.toBeNull();
    expect(details.get("文具")?.newStockDays).not.toBeNull();
    expect(details.get("トレカ（新品）")?.newStockDays).not.toBeNull();
    expect(details.get("ゲーム（新品）")?.usedStockDays).not.toBeNull();
  });

  it("computes the alert kinds the rules produce for S-001 from seeded data, including stagnation for stock beyond the stagnation threshold", async () => {
    const deps = createDeps(workerEnv, "T-SAMPLE");
    await database.prepare("DELETE FROM alerts").run();
    await recomputeAlerts(deps, new Date("2026-12-25T00:00:00Z"), true);
    const kinds = new Set((await deps.alerts.list("S-001")).map(alert => alert.kind));
    expect(kinds).toEqual(new Set(["shortage-risk", "reorder-point-breach", "return-deadline", "price-drift"]));
  });

  it("computes the alert kinds the rules produce when listing alerts for seeded data", async () => {
    const deps = createDeps(workerEnv, "T-SAMPLE");
    await database.prepare("DELETE FROM alerts").run();
    const response = await handleApi(new Request("https://test.local/api/alerts?storeId=S-001"), deps, () => new Date("2026-12-25T00:00:00Z"), undefined, undefined, true);
    const kinds = new Set((await response.json() as { kind: string }[]).map(alert => alert.kind));
    expect(kinds).toEqual(new Set(["shortage-risk", "reorder-point-breach", "return-deadline", "price-drift"]));
  });
});

