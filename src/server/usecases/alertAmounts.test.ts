import { describe, expect, it } from "vitest";
import { MemoryDeps } from "../adapter/memory";
import { listAlerts, recomputeAlerts } from "./alerts";
import { importSalesAndPurchases } from "./salesImport";
import { smaregiPurchaseCsv } from "../domain/__fixtures__/import/smaregiPurchase";
import type { Product } from "../domain/types";

const product = (overrides: Partial<Product>): Product =>
  ({
    id: "P-1",
    name: "テスト商品",
    code: "C-1",
    jan: "4900000000001",
    department: "本",
    condition: "new",
    price: 500,
    leadTimeDays: 3,
    safetyStock: 0,
    targetStock: 0,
    tradeTerm: "買切",
    returnDeadline: null,
    ...overrides,
  }) as Product;

const steadySales = Array.from({ length: 12 }, (_, month) => ({
  storeId: "S-001",
  productId: "P-1",
  soldOn: `2026-${String(month + 1).padStart(2, "0")}-01`,
  quantity: 31,
}));

describe("alert amounts follow the recommended order quantity", () => {
  it.each([
    { name: "with a latest unit cost", unitCost: 300 as number | null },
    { name: "without a unit cost", unitCost: null as number | null },
  ])("$name", async ({ unitCost }) => {
    const d = new MemoryDeps();
    d.productsData.push(product({}));
    d.salesData.push(...steadySales);
    d.stocks.push({ storeId: "S-001", productId: "P-1", onHand: 1, inTransit: 0, onOrder: 1, asOf: "2026-12-18" });
    if (unitCost !== null) await d.purchaseCosts.apply({ productId: "P-1", unitCost, arrivedOn: "2026-12-10" });
    await recomputeAlerts(d, new Date("2026-12-18T00:00:00Z"), true);
    const [row] = (await listAlerts(d, undefined, undefined, true)).filter((alert) => alert.kind === "reorder-point-breach" || alert.kind === "shortage-risk");
    expect(row).toBeDefined();
    expect(row.effectiveStock).toBe(2);
    const expectedQuantity = Math.ceil(Math.max(0, row.targetStock - row.effectiveStock));
    expect(row.quantity).toBe(expectedQuantity);
    expect(row.price).toBe(500);
    expect(row.unitCost).toBe(unitCost);
    expect(row.purchaseAmount).toBe(unitCost === null ? null : expectedQuantity * unitCost);
    expect(row.profitAmount).toBe(unitCost === null ? null : expectedQuantity * (500 - unitCost));
  });
});

describe("purchase CSV import keeps the latest unit cost", () => {
  it("applies the cost of an accepted arrival and reads the stored CSV back", async () => {
    const d = new MemoryDeps();
    d.productsData.push(product({ jan: "4900000000001" }));
    d.storesData.push({ id: "S-001", name: "テスト店舗A", code: "STORE-A", departments: ["本"] });
    const bytes = new TextEncoder().encode(smaregiPurchaseCsv);
    const result = await importSalesAndPurchases(d, bytes, "2026-12-24T00:00:00Z", undefined, true);
    expect(result.inserted).toBe(1);
    expect(await d.purchaseCosts.list()).toEqual([{ productId: "P-1", unitCost: 300, arrivedOn: "2026-12-19" }]);
    expect(await d.imports.listPurchaseCsvs()).toEqual([expect.stringContaining("RCV-001")]);
  });
});
