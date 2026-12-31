import { describe, expect, it } from "vitest";
import { demandRowsOf, type DemandRow } from "./demandPlanning";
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
      expected: [{ weekStart: "2026-12-14", month: "2026-12", firstSoldOn: "2026-12-14", quantity: 3, amount: null, recent4: 3, previous4: 0, nextMonthFirstSoldOn: null, nextMonthQuantity: 0 }],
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
        { weekStart: "2026-11-02", month: "2026-11", firstSoldOn: "2026-11-02", quantity: 6, amount: null, recent4: 0, previous4: 2, nextMonthFirstSoldOn: null, nextMonthQuantity: 0 },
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
        { weekStart: "2025-06-09", month: "2025-06", firstSoldOn: "2025-06-15", quantity: 3, amount: null, recent4: 3, previous4: 0, nextMonthFirstSoldOn: null, nextMonthQuantity: 0 },
      ],
    },
  ])("$name", ({ asOf, sales, expected }) => {
    const actual = demandRowsOf(sales as Sale[], asOf).map(({ weekStart, month, firstSoldOn, quantity, amount, recent4, previous4, nextMonthFirstSoldOn, nextMonthQuantity }) => ({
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

