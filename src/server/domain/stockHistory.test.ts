import { describe, expect, it } from "vitest";
import { stockoutRateOf } from "./stockHistory";
import type { Stock } from "./types";

const stock = (storeId: string, productId: string, onHand: number): Stock => ({
  storeId,
  productId,
  onHand,
  inTransit: 0,
  onOrder: 0,
  asOf: "2026-12-25",
});

describe("stockoutRateOf", () => {
  it.each([
    {
      name: "uses the mean of daily stockout shares and latest stock fallback",
      soldPairs: [{ storeId: "S-1", productId: "P-1" }, { storeId: "S-2", productId: "P-2" }],
      latestStocks: [stock("S-2", "P-2", 4)],
      history: [
        { storeId: "S-1", productId: "P-1", date: "2026-12-23", onHand: 0 },
        { storeId: "S-1", productId: "P-1", date: "2026-12-24", onHand: 2 },
      ],
      expected: 0.25,
    },
    {
      name: "uses the latest stock when a sold pair has no daily history",
      soldPairs: [{ storeId: "S-1", productId: "P-1" }],
      latestStocks: [stock("S-1", "P-1", 0)],
      history: [],
      expected: 1,
    },
    {
      name: "ignores sold pairs with neither a history row nor a latest stock",
      soldPairs: [{ storeId: "S-1", productId: "P-1" }],
      latestStocks: [],
      history: [],
      expected: null,
    },
  ] as const)("$name", ({ soldPairs, latestStocks, history, expected }) => {
    expect(stockoutRateOf({ soldPairs, latestStocks, history })).toBe(expected);
  });
});
