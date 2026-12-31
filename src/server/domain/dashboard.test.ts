import { describe, expect, it } from "vitest";
import { buildDashboardSummary, type DashboardAlert } from "./dashboard";

const alert = (overrides: Partial<DashboardAlert>): DashboardAlert => ({
  kind: "reorder-point-breach",
  status: "未対応",
  productId: "P-1",
  purchaseAmount: null,
  profitAmount: null,
  stockValueAmount: null,
  ...overrides,
});

describe("buildDashboardSummary", () => {
  it.each([
    {
      name: "adds known amounts and counts the unknown ones separately",
      input: {
        alerts: [
          alert({ purchaseAmount: 1000, profitAmount: 300 }),
          alert({ kind: "shortage-risk", purchaseAmount: null, profitAmount: 200 }),
          alert({ kind: "stagnation", stockValueAmount: 5000 }),
        ],
        stocks: [
          { productId: "P-1", onHand: 2, unitCost: 100 },
          { productId: "P-2", onHand: 0, unitCost: 100 },
          { productId: "P-3", onHand: 4, unitCost: null },
        ],
        products: [
          { id: "P-1", unitCost: 100 },
          { id: "P-2", unitCost: null },
        ],
      },
      expected: {
        stock: { productCount: 2, amount: 200 },
        toPurchase: { count: 2, amount: 1000, withoutCostCount: 1 },
        stagnant: { count: 1, amount: 5000 },
        shortageRisk: { count: 1, profitAmount: 200 },
        productsWithoutCostCount: 1,
      },
    },
    {
      name: "ignores alerts already handled",
      input: {
        alerts: [alert({ status: "対応済み", purchaseAmount: 500 }), alert({ kind: "stagnation", status: "対応中", stockValueAmount: 9 })],
        stocks: [],
        products: [],
      },
      expected: {
        stock: { productCount: 0, amount: 0 },
        toPurchase: { count: 0, amount: 0, withoutCostCount: 0 },
        stagnant: { count: 0, amount: 0 },
        shortageRisk: { count: 0, profitAmount: 0 },
        productsWithoutCostCount: 0,
      },
    },
  ])("$name", ({ input, expected }) => {
    expect(buildDashboardSummary(input)).toEqual(expected);
  });

  it("returns null amounts when a populated card has no known unit costs", () => {
    expect(
      buildDashboardSummary({
        alerts: [
          alert({ kind: "stagnation", stockValueAmount: null }),
          alert({ kind: "shortage-risk", profitAmount: null }),
        ],
        stocks: [{ productId: "P-1", onHand: 1, unitCost: null }],
        products: [],
      }),
    ).toEqual({
      stock: { productCount: 1, amount: null },
      toPurchase: { count: 1, amount: null, withoutCostCount: 1 },
      stagnant: { count: 1, amount: null },
      shortageRisk: { count: 1, profitAmount: null },
      productsWithoutCostCount: 0,
    });
  });

  it.each([
    {
      name: "keeps the shortage risk for a duplicate product-store pair",
      alerts: [
        alert({ storeId: "S-1", purchaseAmount: 100 }),
        alert({ storeId: "S-1", kind: "shortage-risk", purchaseAmount: 200 }),
      ],
      expected: { count: 1, amount: 200, withoutCostCount: 0 },
    },
    {
      name: "counts a product-store pair with no purchase cost once",
      alerts: [
        alert({ storeId: "S-1", purchaseAmount: null }),
        alert({ storeId: "S-1", kind: "shortage-risk", purchaseAmount: null }),
      ],
      expected: { count: 1, amount: null, withoutCostCount: 1 },
    },
  ])("$name", ({ alerts, expected }) => {
    expect(
      buildDashboardSummary({ alerts, stocks: [], products: [] }).toPurchase,
    ).toEqual(expected);
  });

  it("keeps zero amounts when a card has no items", () => {
    expect(buildDashboardSummary({ alerts: [], stocks: [], products: [] })).toEqual({
      stock: { productCount: 0, amount: 0 },
      toPurchase: { count: 0, amount: 0, withoutCostCount: 0 },
      stagnant: { count: 0, amount: 0 },
      shortageRisk: { count: 0, profitAmount: 0 },
      productsWithoutCostCount: 0,
    });
  });
});
