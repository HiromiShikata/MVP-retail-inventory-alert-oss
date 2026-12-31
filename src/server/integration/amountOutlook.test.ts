import { env } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { D1Deps } from "../adapter/d1";

const migrations = import.meta.glob("../../../migrations/*.sql", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;
const database = env.DB;
const tenantId = "T-AMOUNT-OUTLOOK";
const otherTenantId = "T-AMOUNT-OTHER";

const applyMigration = async (sql: string) => {
  const statements = sql
    .split(";")
    .map((value) => value.trim())
    .filter(Boolean);
  for (let index = 0; index < statements.length; index += 50)
    await database.batch(
      statements
        .slice(index, index + 50)
        .map((statement) => database.prepare(statement)),
    );
};

describe("sales amount D1 adapter", () => {
  beforeAll(async () => {
    const files = Object.entries(migrations).sort(([left], [right]) =>
      left.localeCompare(right),
    );
    for (const [, sql] of files) await applyMigration(sql);
    await database.batch([
      database
        .prepare("DELETE FROM sales_monthly_amount WHERE tenant_id IN (?,?)")
        .bind(tenantId, otherTenantId),
      database
        .prepare("DELETE FROM product_sources WHERE tenant_id IN (?,?)")
        .bind(tenantId, otherTenantId),
      database
        .prepare(
          "INSERT INTO product_sources(tenant_id,product_id,source,source_code,unit) VALUES(?,'P-AMOUNT-1','estat-household-survey','01','yen')",
        )
        .bind(tenantId),
      database
        .prepare(
          "INSERT INTO sales_monthly_amount(tenant_id,store_id,product_id,period,amount,unit) VALUES(?,'S-AMOUNT','P-AMOUNT-1','2026-09',1234,'yen'),(?,'S-AMOUNT','P-AMOUNT-1','2026-10',1300,'yen'),(?,'S-AMOUNT','P-AMOUNT-2','2026-10',45.5,'million_yen')",
        )
        .bind(tenantId, tenantId, tenantId),
      database
        .prepare(
          "INSERT INTO sales_monthly_amount(tenant_id,store_id,product_id,period,amount,unit) VALUES(?,'S-OTHER','P-AMOUNT-9','2026-10',9,'yen')",
        )
        .bind(otherTenantId),
    ]);
  });

  it("lists only the tenant's monthly amounts, each with its product source", async () => {
    const rows = await new D1Deps(
      database,
      tenantId,
    ).salesAmounts.listMonthly();
    expect(rows).toEqual([
      {
        storeId: "S-AMOUNT",
        productId: "P-AMOUNT-1",
        period: "2026-09",
        amount: 1234,
        unit: "yen",
        source: "estat-household-survey",
      },
      {
        storeId: "S-AMOUNT",
        productId: "P-AMOUNT-1",
        period: "2026-10",
        amount: 1300,
        unit: "yen",
        source: "estat-household-survey",
      },
      {
        storeId: "S-AMOUNT",
        productId: "P-AMOUNT-2",
        period: "2026-10",
        amount: 45.5,
        unit: "million_yen",
        source: null,
      },
    ]);
  });

  it("filters by store and product", async () => {
    const adapter = new D1Deps(database, tenantId).salesAmounts;
    expect(await adapter.listMonthly("S-OTHER")).toEqual([]);
    expect(
      (await adapter.listMonthly(undefined, "P-AMOUNT-2")).map(
        (row) => row.period,
      ),
    ).toEqual(["2026-10"]);
  });
});
