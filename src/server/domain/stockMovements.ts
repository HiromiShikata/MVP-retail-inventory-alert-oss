import type { Stock } from "./types";

export type StockMovement = {
  storeId: string;
  productId: string;
  occurredOn: string;
  kind: "opening" | "purchase" | "sale" | "adjustment";
  onHandDelta: number;
  inTransitDelta: number;
  onOrderDelta: number;
};

export const stockAsOf = (movements: readonly StockMovement[], asOf: string): Stock[] => {
  const totals = new Map<string, Stock>();
  for (const movement of movements) {
    if (movement.occurredOn > asOf) continue;
    const key = `${movement.storeId}\u0000${movement.productId}`;
    const current = totals.get(key) ?? { storeId: movement.storeId, productId: movement.productId, onHand: 0, inTransit: 0, onOrder: 0, asOf };
    current.onHand += movement.onHandDelta;
    current.inTransit += movement.inTransitDelta;
    current.onOrder += movement.onOrderDelta;
    totals.set(key, current);
  }
  return [...totals.values()];
};
