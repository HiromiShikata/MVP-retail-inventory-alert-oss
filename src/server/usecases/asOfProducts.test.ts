import { describe, expect, it } from "vitest";
import type { Product, Sale, Stock } from "../domain/types";
import { productsAsOf } from "./asOfProducts";

const product: Product = { id: "P-1", name: "商品", code: "C-1", jan: "1", department: "文具", condition: "new", price: 100, leadTimeDays: 1, safetyStock: 1, targetStock: 4 };

describe("productsAsOf", () => {
  it("passes the selected date as the average-sales base date", () => {
    const selectedAsOfDate = "2026-12-24";
    const stocks: Stock[] = [{ storeId: "S-1", productId: "P-1", onHand: 2, inTransit: 0, onOrder: 0, asOf: "2026-12-01" }];
    const sales: Sale[] = [
      { storeId: "S-1", productId: "P-1", soldOn: "2025-12-24", quantity: 100 },
      { storeId: "S-1", productId: "P-1", soldOn: "2025-12-25", quantity: 2 },
      { storeId: "S-1", productId: "P-1", soldOn: selectedAsOfDate, quantity: 3 },
    ];

    expect(productsAsOf([product], stocks, sales, selectedAsOfDate, sales, selectedAsOfDate, undefined, undefined, true)[0]?.averageDailySales).toBe(5 / 365);
  });
});
