import { describe, expect, it } from "vitest";
import { demandRowsOf, demandRowsOfWeeklySales, type DemandRow } from "./demandPlanning";
import type { Sale } from "./types";

describe("demandRowsOf", () => {
  it.each([
    {
      name: "keeps a partial priced week unpriced when one day has no amount",
      asOf: "2026-12-15",
      sales: [
        { storeId: "S-1", productId: "P-1", soldOn: "2026-12-14", quantity: 2, amount: 180 },
        { storeId: "S-1", productId: "P-1", soldOn: "2026-12-15", quantity: 1, amount: null },
      ],
      expected: [{ weekStart: "2026-12-14", month: "2026-12", firstSoldOn: "2026-12-14", quantity: 3, amount: null, recent4: 2, previous4: 0, nextMonthFirstSoldOn: null, nextMonthQuantity: 0 }],
    },
    {
      name: "keeps one row and records the later month when a week crosses a month",
      asOf: "2026-12-31",
      sales: [
        { storeId: "S-1", productId: "P-1", soldOn: "2026-11-30", quantity: 2, amount: 200 },
        { storeId: "S-1", productId: "P-1", soldOn: "2026-12-01", quantity: 3, amount: 300 },
      ],
      expected: [{ weekStart: "2026-11-30", month: "2026-11", firstSoldOn: "2026-11-30", quantity: 5, amount: 500, recent4: 0, previous4: 5, nextMonthFirstSoldOn: "2026-12-01", nextMonthQuantity: 3 }],
    },
    {
      name: "uses inclusive 27 and 55 day boundaries",
      asOf: "2026-12-28",
      sales: [
        { storeId: "S-1", productId: "P-1", soldOn: "2026-12-01", quantity: 1 },
        { storeId: "S-1", productId: "P-1", soldOn: "2026-11-03", quantity: 2 },
        { storeId: "S-1", productId: "P-1", soldOn: "2026-11-02", quantity: 4 },
        { storeId: "S-1", productId: "P-1", soldOn: "2026-10-04", quantity: 8 },
      ],
      expected: [
        { weekStart: "2026-09-28", month: "2026-10", firstSoldOn: "2026-10-04", quantity: 8, amount: null, recent4: 0, previous4: 0, nextMonthFirstSoldOn: null, nextMonthQuantity: 0 },
        { weekStart: "2026-11-02", month: "2026-11", firstSoldOn: "2026-11-02", quantity: 6, amount: null, recent4: 0, previous4: 6, nextMonthFirstSoldOn: null, nextMonthQuantity: 0 },
        { weekStart: "2026-11-30", month: "2026-12", firstSoldOn: "2026-12-01", quantity: 1, amount: null, recent4: 1, previous4: 0, nextMonthFirstSoldOn: null, nextMonthQuantity: 0 },
      ],
    },
    {
      name: "filters sales after and before a past as-of date",
      asOf: "2025-06-15",
      sales: [
        { storeId: "S-1", productId: "P-1", soldOn: "2024-06-16", quantity: 1 },
        { storeId: "S-1", productId: "P-1", soldOn: "2024-06-15", quantity: 2 },
        { storeId: "S-1", productId: "P-1", soldOn: "2025-06-15", quantity: 3 },
        { storeId: "S-1", productId: "P-1", soldOn: "2025-06-16", quantity: 4 },
      ],
      expected: [
        { weekStart: "2024-06-10", month: "2024-06", firstSoldOn: "2024-06-16", quantity: 1, amount: null, recent4: 0, previous4: 0, nextMonthFirstSoldOn: null, nextMonthQuantity: 0 },
        { weekStart: "2025-06-09", month: "2025-06", firstSoldOn: "2025-06-15", quantity: 3, amount: null, recent4: 0, previous4: 0, nextMonthFirstSoldOn: null, nextMonthQuantity: 0 },
      ],
    },
  ])("$name", ({ asOf, sales, expected }) => {
    const actual = demandRowsOf(sales as Sale[], asOf, true).map(({ weekStart, month, firstSoldOn, quantity, amount, recent4, previous4, nextMonthFirstSoldOn, nextMonthQuantity }) => ({
      weekStart,
      month,
      firstSoldOn,
      quantity,
      amount,
      recent4,
      previous4,
      nextMonthFirstSoldOn,
      nextMonthQuantity,
    }));
    expect(actual).toEqual(expected as Omit<DemandRow, "storeId" | "productId">[]);
  });

});

describe("demandRowsOfWeeklySales", () => {
  it.each([
    {
      name: "keeps null amounts and quantity zero",
      asOf: "2026-12-15",
      weeklyRows: [{ productId: "P-1", weeksJson: JSON.stringify([["S-1", "2026-12-14", [2, 1, 0, null, null, null, null], [180, null, 0, null, null, null, null]]]) }],
      sales: [
        { storeId: "S-1", productId: "P-1", soldOn: "2026-12-14", quantity: 2, amount: 180 },
        { storeId: "S-1", productId: "P-1", soldOn: "2026-12-15", quantity: 1, amount: null },
        { storeId: "S-1", productId: "P-1", soldOn: "2026-12-16", quantity: 0, amount: 0 },
      ],
    },
    {
      name: "clips the one-year window and keeps cross-month week totals",
      asOf: "2026-12-31",
      weeklyRows: [{ productId: "P-1", weeksJson: JSON.stringify([["S-1", "2025-12-29", [null, null, 9, 7, null, null, null], [null, null, null, null, null, null, null]], ["S-1", "2026-01-26", [null, null, null, null, 8, null, null], [null, null, null, null, null, null, null]], ["S-1", "2026-12-28", [null, null, null, 3, null, null, null], [null, null, null, null, null, null, null]]]) },
      ],
      sales: [
        { storeId: "S-1", productId: "P-1", soldOn: "2025-12-31", quantity: 9, amount: null },
        { storeId: "S-1", productId: "P-1", soldOn: "2026-01-30", quantity: 8, amount: null },
        { storeId: "S-1", productId: "P-1", soldOn: "2026-01-01", quantity: 7, amount: null },
        { storeId: "S-1", productId: "P-1", soldOn: "2026-12-31", quantity: 3, amount: null },
      ],
    },
    {
      name: "computes recent and previous four-week boundaries",
      asOf: "2026-12-28",
      weeklyRows: [{ productId: "P-1", weeksJson: JSON.stringify([["S-1", "2026-11-02", [8, 4, null, null, null, null, null], [null, null, null, null, null, null, null]], ["S-1", "2026-10-26", [null, null, null, null, null, null, 16], [null, null, null, null, null, null, null]], ["S-1", "2026-11-30", [null, 1, 2, null, null, null, null], [null, null, null, null, null, null, null]], ["S-1", "2026-09-28", [null, null, null, null, null, null, 32], [null, null, null, null, null, null, null]]]) }],
      sales: [
        { storeId: "S-1", productId: "P-1", soldOn: "2026-12-01", quantity: 1, amount: null },
        { storeId: "S-1", productId: "P-1", soldOn: "2026-12-02", quantity: 2, amount: null },
        { storeId: "S-1", productId: "P-1", soldOn: "2026-11-03", quantity: 4, amount: null },
        { storeId: "S-1", productId: "P-1", soldOn: "2026-11-02", quantity: 8, amount: null },
        { storeId: "S-1", productId: "P-1", soldOn: "2026-11-01", quantity: 16, amount: null },
        { storeId: "S-1", productId: "P-1", soldOn: "2026-10-04", quantity: 32, amount: null },
      ],
    },
  ])("$name", ({ asOf, weeklyRows, sales }) => {
    expect(demandRowsOfWeeklySales(weeklyRows, asOf)).toEqual(demandRowsOf(sales as Sale[], asOf, true));
  });
});
