import { env } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { D1Deps } from "../adapter/d1";
import { importSalesAndPurchases } from "../usecases/salesImport";

type MigrationMap = Record<string, string>;
declare global { interface ImportMeta { glob: (pattern: string, options: { query: string; import: "default"; eager: true }) => MigrationMap } }
const migrations = import.meta.glob("../../../migrations/*.sql", { query: "?raw", import: "default", eager: true });
const database = env.DB;
const tenantId = "T-SAMPLE";
const applyMigration = async (sql: string) => {
  const statements = sql.split(";").map((value) => value.trim()).filter(Boolean);
  for (let index = 0; index < statements.length; index += 50) await database.batch(statements.slice(index, index + 50).map((statement) => database.prepare(statement)));
};
const bytes = (value: string) => new TextEncoder().encode(value);
const purchaseCsv = "取引明細ID,入荷日,発注日,店舗コード,商品コード,商品名,部門名,数量\nRCV-D1-38621,2026/12/19 09:00:00,2026/12/09,S-001,9780000003218,サンプル商品A,本・コミック,4";
const saleCsv = "取引明細ID,取引日時,店舗コード,商品コード,商品名,部門名,数量,販売単価,値引き後計\nTX-D1-38621,2026/12/20 09:30:00,S-001,9780000003218,サンプル商品A,本・コミック,2,1200,2400";

describe("D1 purchase receipt integration", () => {
  beforeAll(async () => {
    const files = Object.entries(migrations).filter(([path]) => /\/00\d\d_[^/]+\.sql$/.test(path)).sort(([left], [right]) => left.localeCompare(right));
    for (const [, sql] of files) await applyMigration(sql);
  });

  it("persists orderedOn, omits sales receipts, and de-duplicates imports through D1Deps", async () => {
    const deps = new D1Deps(database, tenantId);
    await importSalesAndPurchases(deps, bytes(purchaseCsv), "2026-12-24T00:00:00Z", undefined, true);
    await importSalesAndPurchases(deps, bytes(purchaseCsv), "2026-12-24T00:00:00Z", undefined, true);
    await importSalesAndPurchases(deps, bytes(saleCsv), "2026-12-24T00:00:00Z", undefined, true);
    const receipts = await deps.purchaseReceipts.list("S-001", "P-001");
    expect(receipts).toEqual([{ id: "smaregi-purchase:RCV-D1-38621:9780000003218:1", storeId: "S-001", productId: "P-001", orderedOn: "2026-12-09", receivedOn: "2026-12-19", quantity: 4, supplierName: null }]);
  });
});
