import { describe, expect, it } from "vitest";
import { productMetrics } from "./productMetrics";
import type { Product, Sale, Stock } from "./types";

const product: Product = { id: "P-1", name: "商品", code: "C-1", jan: "1", department: "文具", condition: "new", price: 100, leadTimeDays: 1, safetyStock: 1, targetStock: 4 };
describe("product metrics", () => {
  it("builds twelve months through the latest data month", () => {
    const stocks: Stock[] = [{ storeId: "S-1", productId: "P-1", onHand: 2, inTransit: 0, onOrder: 0, asOf: "2026-12-17" }];
    const sales: Sale[] = [{ storeId: "S-1", productId: "P-1", soldOn: "2026-12-01", quantity: 3 }];
    expect(productMetrics(product, stocks, sales)).toMatchObject({ monthlySales: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3], salesMonths: ["2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"], sellThroughRate: 0.6, stockByStore: [{ storeId: "S-1", onHand: 2, targetStock: 4 }] });
  });

  it("sums twelve weekly buckets ending on the explicit UTC as-of date", () => {
    const asOfDate = "2026-12-21";
    const stocks: Stock[] = [{ storeId: "S-1", productId: "P-1", onHand: 2, inTransit: 0, onOrder: 0, asOf: asOfDate }];
    const weeklySalesSource: Sale[] = [
      { storeId: "S-1", productId: "P-1", soldOn: "2026-09-29", quantity: 2 },
      { storeId: "S-1", productId: "P-1", soldOn: "2026-10-06", quantity: 3 },
      { storeId: "S-1", productId: "P-1", soldOn: "2026-10-20", quantity: 5 },
      { storeId: "S-1", productId: "P-1", soldOn: "2026-11-03", quantity: 7 },
      { storeId: "S-1", productId: "P-1", soldOn: "2026-11-17", quantity: 11 },
      { storeId: "S-1", productId: "P-1", soldOn: "2026-12-01", quantity: 13 },
      { storeId: "S-1", productId: "P-1", soldOn: "2026-12-15", quantity: 17 },
      { storeId: "S-2", productId: "P-1", soldOn: "2026-09-30", quantity: 1 },
      { storeId: "S-2", productId: "P-1", soldOn: "2026-10-12", quantity: 4 },
      { storeId: "S-2", productId: "P-1", soldOn: "2026-10-20", quantity: 6 },
      { storeId: "S-2", productId: "P-1", soldOn: "2026-11-10", quantity: 8 },
      { storeId: "S-2", productId: "P-1", soldOn: "2026-11-24", quantity: 10 },
      { storeId: "S-2", productId: "P-1", soldOn: "2026-12-08", quantity: 12 },
      { storeId: "S-2", productId: "P-1", soldOn: "2026-12-21", quantity: 14 },
    ];

    expect(productMetrics(product, stocks, weeklySalesSource, weeklySalesSource).weeklySales).toEqual([3, 3, 4, 11, 0, 7, 8, 11, 10, 13, 12, 31]);
  });

  it("reports the UTC start date for each weekly bucket while preserving totals", () => {
    const asOfDate = "2026-12-21";
    const stocks: Stock[] = [{ storeId: "S-1", productId: "P-1", onHand: 2, inTransit: 0, onOrder: 0, asOf: asOfDate }];
    const sales: Sale[] = [
      { storeId: "S-1", productId: "P-1", soldOn: "2026-09-29", quantity: 2 },
      { storeId: "S-1", productId: "P-1", soldOn: "2026-10-06", quantity: 3 },
      { storeId: "S-1", productId: "P-1", soldOn: "2026-10-20", quantity: 5 },
      { storeId: "S-1", productId: "P-1", soldOn: "2026-11-03", quantity: 7 },
      { storeId: "S-1", productId: "P-1", soldOn: "2026-11-17", quantity: 11 },
      { storeId: "S-1", productId: "P-1", soldOn: "2026-12-01", quantity: 13 },
      { storeId: "S-1", productId: "P-1", soldOn: "2026-12-15", quantity: 17 },
    ];
    const metrics = productMetrics(product, stocks, sales, sales, asOfDate) as typeof productMetrics extends (...args: never[]) => infer Result ? Result & { weeklySalesStartDates?: string[] } : never;
    const starts = metrics.weeklySalesStartDates;
    expect(metrics.weeklySales).toEqual([2, 3, 0, 5, 0, 7, 0, 11, 0, 13, 0, 17]);
    expect(starts).toHaveLength(12);
    sales.forEach((sale) => {
      const bucketIndex = metrics.weeklySales?.findIndex((total) => total === sale.quantity);
      expect(bucketIndex).toBeGreaterThanOrEqual(0);
      const start = starts?.[bucketIndex ?? -1];
      const next = starts?.[(bucketIndex ?? -1) + 1] ?? "2026-12-22";
      expect(start && start <= sale.soldOn).toBe(true);
      expect(sale.soldOn < next).toBe(true);
    });
  });
});
