import { describe, expect, it } from "vitest";
import { MemoryDeps } from "../adapter/memory";
import { dashboardForAccess } from "./dashboard";
import { rebuildPurchaseCostsFromImports } from "./purchaseCosts";
import { smaregiPurchaseCsv } from "../domain/__fixtures__/import/smaregiPurchase";
import { parseCsvRecords, parseImportLines } from "../domain/salesImport";
import type { Product } from "../domain/types";
import { selectPurchaseNowAlerts } from "../../domain/purchaseNowAlerts";
import { listAlerts } from "./alerts";

const product = (id: string, jan: string, price: number): Product =>
  ({ id, name: `商品 ${id}`, code: `C-${id}`, jan, department: "本・コミック", condition: "new", price, leadTimeDays: 3, safetyStock: 0, targetStock: 0, tradeTerm: "買切", returnDeadline: null }) as Product;

const steadySales = (productId: string) =>
  Array.from({ length: 12 }, (_, month) => ({ storeId: "S-001", productId, soldOn: `2026-${String(month + 1).padStart(2, "0")}-01`, quantity: 31 }));

const applyPurchaseLines = async (deps: MemoryDeps, csv: string) => {
  const parsed = parseImportLines("smaregi-purchase", parseCsvRecords(csv));
  for (const line of parsed.lines) {
    await deps.imports.applyImportLine({
      sourceKey: line.sourceKey,
      format: "smaregi-purchase",
      importedAt: "2026-12-24T00:00:00Z",
      storeId: line.storeCode,
      productId: line.productJan === "4900000000001" ? "P-1" : line.productJan,
      date: line.date,
      kind: "purchase",
      quantity: line.quantity,
      orderedOn: line.orderedOn,
    });
  }
};

describe("rebuildPurchaseCostsFromImports", () => {
  it("derives the latest unit cost from the stored purchase CSV once, then keeps the stored result", async () => {
    const d = new MemoryDeps();
    d.productsData.push(product("P-1", "4900000000001", 500), product("P-2", "4900000000002", 800));
    d.importCsvData.push({ kind: "smaregi-purchase", csv: smaregiPurchaseCsv });
    await applyPurchaseLines(d, smaregiPurchaseCsv);
    await rebuildPurchaseCostsFromImports(d, "2026-12-24T00:00:00Z");
    expect(await d.purchaseCosts.list()).toEqual([{ productId: "P-1", unitCost: 300, arrivedOn: "2026-12-19" }]);
    const laterCsv = smaregiPurchaseCsv.replace("1200", "9999");
    d.importCsvData.push({ kind: "smaregi-purchase", csv: laterCsv });
    await applyPurchaseLines(d, laterCsv);
    await rebuildPurchaseCostsFromImports(d, "2026-12-25T00:00:00Z");
    expect(await d.purchaseCosts.list()).toEqual([{ productId: "P-1", unitCost: 300, arrivedOn: "2026-12-19" }]);
  });

  it.each([
    {
      name: "unknown store",
      rejectedCsv: smaregiPurchaseCsv.replace("RCV-001", "RCV-REJECTED").replace("STORE-A", "UNKNOWN-STORE").replace("1200", "9999"),
    },
    {
      name: "department mismatch",
      rejectedCsv: smaregiPurchaseCsv.replace("RCV-001", "RCV-REJECTED").replace("本", "雑貨").replace("1200", "9999"),
    },
    {
      name: "out-of-scope source key",
      rejectedCsv: smaregiPurchaseCsv.replace("RCV-001", "RCV-REJECTED").replace("1200", "9999"),
    },
  ])("does not rebuild a cost from a rejected $name row", async ({ rejectedCsv }) => {
    const d = new MemoryDeps();
    d.productsData.push(product("P-1", "4900000000001", 500));
    d.importCsvData.push({ kind: "smaregi-purchase", csv: `${smaregiPurchaseCsv}\n${rejectedCsv.split("\n")[1]}` });
    await applyPurchaseLines(d, smaregiPurchaseCsv);
    const parsed = parseImportLines("smaregi-purchase", parseCsvRecords(rejectedCsv));

    expect(parsed.lines).toHaveLength(1);
    await rebuildPurchaseCostsFromImports(d, "2026-12-24T00:00:00Z");

    expect(await d.purchaseCosts.list()).toEqual([{ productId: "P-1", unitCost: 300, arrivedOn: "2026-12-19" }]);
  });
});

describe("dashboardForAccess", () => {
  it("counts the unhandled purchases, stagnation and shortage, and orders purchases by urgency", async () => {
    const d = new MemoryDeps();
    d.productsData.push(product("P-1", "4900000000001", 500), product("P-2", "4900000000002", 800));
    d.salesData.push(...steadySales("P-1"), ...steadySales("P-2"));
    d.stocks.push(
      { storeId: "S-001", productId: "P-1", onHand: 1, inTransit: 0, onOrder: 0, asOf: "2026-12-18" },
      { storeId: "S-001", productId: "P-2", onHand: 0, inTransit: 0, onOrder: 0, asOf: "2026-12-18" },
    );
    d.importCsvData.push({ kind: "smaregi-purchase", csv: smaregiPurchaseCsv });
    await applyPurchaseLines(d, smaregiPurchaseCsv);
    const dashboard = await dashboardForAccess(d, new Date("2026-12-18T00:00:00Z"));
    expect(dashboard.summary.productsWithoutCostCount).toBe(1);
    expect(dashboard.summary.toPurchase.count).toBe(dashboard.toPurchase.length);
    expect(new Set(dashboard.toPurchase.map((row) => `${row.productId}\u0000${row.storeId}`)).size).toBe(dashboard.toPurchase.length);
    const stockDays = dashboard.toPurchase.map((row) => row.stockDays ?? Number.POSITIVE_INFINITY);
    expect([...stockDays].sort((a, b) => a - b)).toEqual(stockDays);
    expect(dashboard.toPurchase.every((row) => row.productName.startsWith("商品 "))).toBe(true);
  });

  it("uses the purchase-now selection for dashboard rows and its count", async () => {
    const d = new MemoryDeps();
    d.productsData.push(product("P-1", "4900000000001", 500));
    d.salesData.push(...steadySales("P-1"));
    d.stocks.push({ storeId: "S-001", productId: "P-1", onHand: 5, inTransit: 0, onOrder: 0, asOf: "2026-12-18" });
    await d.purchaseCosts.apply({ productId: "P-1", unitCost: 300, arrivedOn: "2026-12-10" });

    const dashboard = await dashboardForAccess(d, new Date("2026-12-18T00:00:00Z"));
    const expected = selectPurchaseNowAlerts(await listAlerts(d, undefined, undefined, true));

    expect(dashboard.toPurchase.map(({ id }) => id)).toEqual(expected.map(({ id }) => id));
    expect(dashboard.summary.toPurchase.count).toBe(dashboard.toPurchase.length);
  });

  it("lists a product-store once when shortage risk and reorder breach are both unhandled", async () => {
    const d = new MemoryDeps();
    d.productsData.push(product("P-1", "4900000000001", 500));
    d.salesData.push(...steadySales("P-1"));
    d.stocks.push({
      storeId: "S-001",
      productId: "P-1",
      onHand: 5,
      inTransit: 0,
      onOrder: 0,
      asOf: "2026-12-18",
    });
    await d.purchaseCosts.apply({ productId: "P-1", unitCost: 300, arrivedOn: "2026-12-10" });

    const dashboard = await dashboardForAccess(d, new Date("2026-12-18T00:00:00Z"));
    const purchaseAlerts = dashboard.toPurchase.filter((row) => row.productId === "P-1");

    expect(purchaseAlerts).toHaveLength(1);
    expect(purchaseAlerts[0].kind).toBe("shortage-risk");
    expect(dashboard.summary.toPurchase.count).toBe(dashboard.toPurchase.length);
    expect(dashboard.summary.toPurchase.withoutCostCount).toBe(
      dashboard.toPurchase.filter((row) => row.purchaseAmount === null).length,
    );
    expect(dashboard.summary.toPurchase.amount).toBe(purchaseAlerts[0].purchaseAmount);
  });
});

describe("dashboardForAccess purchase costs", () => {
  it("prices the dashboard purchase rows with the costs rebuilt from the imports in the same request", async () => {
    const d = new MemoryDeps();
    d.productsData.push(product("P-1", "4900000000001", 500), product("P-2", "4900000000002", 800));
    d.salesData.push(...steadySales("P-1"), ...steadySales("P-2"));
    d.stocks.push(
      { storeId: "S-001", productId: "P-1", onHand: 1, inTransit: 0, onOrder: 0, asOf: "2026-12-18" },
      { storeId: "S-001", productId: "P-2", onHand: 0, inTransit: 0, onOrder: 0, asOf: "2026-12-18" },
    );
    d.importCsvData.push({ kind: "smaregi-purchase", csv: smaregiPurchaseCsv });
    await applyPurchaseLines(d, smaregiPurchaseCsv);
    expect(await d.purchaseCosts.list()).toEqual([]);

    const dashboard = await dashboardForAccess(d, new Date("2026-12-18T00:00:00Z"));

    const priced = dashboard.toPurchase.find((row) => row.productId === "P-1");
    expect(priced).toBeDefined();
    expect(priced?.purchaseAmount).not.toBeNull();
  });
});
