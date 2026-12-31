import { describe, expect, it } from "vitest";
import { stockAsOf, type StockMovement } from "./stockMovements";

describe("stockAsOf", () => {
  it.each([
    {
      name: "excludes a sale after the reference date",
      asOf: "2026-12-19",
      movements: [
        { storeId: "S-1", productId: "P-1", occurredOn: "2026-12-01", kind: "opening", onHandDelta: 10, inTransitDelta: 1, onOrderDelta: 2 },
        { storeId: "S-1", productId: "P-1", occurredOn: "2026-12-20", kind: "sale", onHandDelta: -3, inTransitDelta: 0, onOrderDelta: 0 },
      ] as StockMovement[],
      expected: [{ storeId: "S-1", productId: "P-1", onHand: 10, inTransit: 1, onOrder: 2, asOf: "2026-12-19" }],
    },
    {
      name: "includes a sale on the reference date",
      asOf: "2026-12-20",
      movements: [
        { storeId: "S-1", productId: "P-1", occurredOn: "2026-12-01", kind: "opening", onHandDelta: 10, inTransitDelta: 1, onOrderDelta: 2 },
        { storeId: "S-1", productId: "P-1", occurredOn: "2026-12-20", kind: "sale", onHandDelta: -3, inTransitDelta: 0, onOrderDelta: 0 },
      ] as StockMovement[],
      expected: [{ storeId: "S-1", productId: "P-1", onHand: 7, inTransit: 1, onOrder: 2, asOf: "2026-12-20" }],
    },
    {
      name: "sums multiple kinds and excludes a later arrival",
      asOf: "2026-12-15",
      movements: [
        { storeId: "S-1", productId: "P-1", occurredOn: "2026-12-01", kind: "opening", onHandDelta: 10, inTransitDelta: 2, onOrderDelta: 5 },
        { storeId: "S-1", productId: "P-1", occurredOn: "2026-12-05", kind: "purchase", onHandDelta: 4, inTransitDelta: -1, onOrderDelta: -2 },
        { storeId: "S-1", productId: "P-1", occurredOn: "2026-12-10", kind: "sale", onHandDelta: -3, inTransitDelta: 0, onOrderDelta: 0 },
        { storeId: "S-1", productId: "P-1", occurredOn: "2026-12-20", kind: "adjustment", onHandDelta: 9, inTransitDelta: 9, onOrderDelta: 9 },
        { storeId: "S-2", productId: "P-1", occurredOn: "2026-12-14", kind: "opening", onHandDelta: 6, inTransitDelta: 0, onOrderDelta: 1 },
      ] as StockMovement[],
      expected: [
        { storeId: "S-1", productId: "P-1", onHand: 11, inTransit: 1, onOrder: 3, asOf: "2026-12-15" },
        { storeId: "S-2", productId: "P-1", onHand: 6, inTransit: 0, onOrder: 1, asOf: "2026-12-15" },
      ],
    },
  ])("$name", ({ movements, asOf, expected }) => {
    expect(stockAsOf(movements, asOf)).toEqual(expected);
  });
});
