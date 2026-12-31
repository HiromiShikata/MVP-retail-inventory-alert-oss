import { describe, expect, it } from "vitest";
import { latestPurchaseCosts } from "./purchaseCost";
import { crossRatioOf, effectiveStockOf, profitAmountOf, amountOf, recommendedOrderQuantity } from "./inventoryAmounts";
import { parseCsvRecords, parsePurchaseCostLines } from "./salesImport";
import { smaregiPurchaseCsv } from "./__fixtures__/import/smaregiPurchase";

describe("latestPurchaseCosts", () => {
  it.each([
    {
      name: "keeps the most recent arrival per product",
      input: [
        { productId: "P-1", unitCost: 100, arrivedOn: "2026-01-01" },
        { productId: "P-1", unitCost: 120, arrivedOn: "2026-03-01" },
        { productId: "P-1", unitCost: 110, arrivedOn: "2026-02-01" },
        { productId: "P-2", unitCost: 50, arrivedOn: "2026-02-10" },
      ],
      expected: [
        { productId: "P-1", unitCost: 120, arrivedOn: "2026-03-01" },
        { productId: "P-2", unitCost: 50, arrivedOn: "2026-02-10" },
      ],
    },
    { name: "returns nothing without arrivals", input: [], expected: [] },
  ])("$name", ({ input, expected }) => {
    expect(latestPurchaseCosts(input)).toEqual(expected);
  });
});

describe("inventory amounts", () => {
  it.each([
    { name: "effective stock adds the order balance", run: () => effectiveStockOf(3, 2), expected: 5 },
    { name: "recommended quantity never goes negative", run: () => recommendedOrderQuantity(10, 14), expected: 0 },
    { name: "recommended quantity is the shortfall", run: () => recommendedOrderQuantity(10, 4), expected: 6 },
    { name: "recommended quantity rounds a fractional shortfall up", run: () => recommendedOrderQuantity(10.5, 4.2), expected: 7 },
    { name: "purchase amount is null without cost", run: () => amountOf(6, null), expected: null },
    { name: "purchase amount is quantity times cost", run: () => amountOf(6, 100), expected: 600 },
    { name: "profit amount is quantity times margin", run: () => profitAmountOf(6, 300, 100), expected: 1200 },
    { name: "cross ratio is null without cost", run: () => crossRatioOf(300, null, 120, 4), expected: null },
    { name: "cross ratio uses the cost", run: () => crossRatioOf(300, 100, 120, 4), expected: 20 },
  ])("$name", ({ run, expected }) => {
    expect(run()).toEqual(expected);
  });
});

describe("unit cost from Smaregi purchase CSV", () => {
  it("divides the total cost by the quantity of each arrival", () => {
    const records = parseCsvRecords(smaregiPurchaseCsv);
    expect(parsePurchaseCostLines(records)).toEqual([
      { line: 2, productJan: "4900000000001", arrivedOn: "2026-12-19", unitCost: 300 },
    ]);
  });
});
