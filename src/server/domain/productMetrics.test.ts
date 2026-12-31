import { describe, expect, it } from "vitest";
import { productMetrics } from "./productMetrics";
import type { Product, Sale, Stock } from "./types";

const product: Product = { id: "P-1", name: "商品", code: "C-1", jan: "1", department: "文具", condition: "new", price: 100, leadTimeDays: 1, safetyStock: 1, targetStock: 4 };
describe("product metrics", () => {
  it("builds twelve months through the latest data month", () => {
    const stocks: Stock[] = [{ storeId: "S-1", productId: "P-1", onHand: 2, inTransit: 0, onOrder: 0, asOf: "2026-12-17" }];
    const sales: Sale[] = [{ storeId: "S-1", productId: "P-1", soldOn: "2026-12-01", quantity: 3 }];
    expect(productMetrics(product, stocks, sales, undefined, undefined, undefined, undefined, true)).toMatchObject({ monthlySales: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 3], salesMonths: ["2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"], sellThroughRate: 0.6, stockByStore: [{ storeId: "S-1", onHand: 2, targetStock: 4 }] });
  });

  it("uses the twelve monthly buckets to calculate average daily sales", () => {
    const stocks: Stock[] = [{ storeId: "S-1", productId: "P-1", onHand: 2, inTransit: 0, onOrder: 0, asOf: "2026-12-17" }];
    const sales: Sale[] = [
      { storeId: "S-1", productId: "P-1", soldOn: "2026-01-15", quantity: 4 },
      { storeId: "S-1", productId: "P-1", soldOn: "2026-12-01", quantity: 8 },
    ];

    expect(productMetrics(product, stocks, sales, undefined, undefined, undefined, undefined, true).averageDailySales).toBe(12 / 365);
  });

  it("uses only the trailing 365 days ending at the stock as-of date", () => {
    const asOfDate = "2026-12-24";
    const stocks: Stock[] = [{ storeId: "S-1", productId: "P-1", onHand: 2, inTransit: 0, onOrder: 0, asOf: asOfDate }];
    const sales: Sale[] = [
      { storeId: "S-1", productId: "P-1", soldOn: "2025-12-24", quantity: 900 },
      { storeId: "S-1", productId: "P-1", soldOn: "2025-12-25", quantity: 2 },
      { storeId: "S-1", productId: "P-1", soldOn: asOfDate, quantity: 3 },
      { storeId: "S-1", productId: "P-1", soldOn: "2026-12-25", quantity: 4 },
    ];

    expect(productMetrics(product, stocks, sales, undefined, undefined, undefined, undefined, true).averageDailySales).toBe(5 / 365);
  });

  it("uses the latest sale date as the end of the trailing 365-day window without stock rows", () => {
    const sales: Sale[] = [
      { storeId: "S-1", productId: "P-1", soldOn: "2025-01-10", quantity: 100 },
      { storeId: "S-1", productId: "P-1", soldOn: "2025-03-05", quantity: 5 },
      { storeId: "S-1", productId: "P-1", soldOn: "2025-12-20", quantity: 3 },
      { storeId: "S-1", productId: "P-1", soldOn: "2026-03-01", quantity: 4 },
    ];

    expect(productMetrics(product, [], sales, undefined, undefined, undefined, undefined, true).averageDailySales).toBe(12 / 365);
  });

  it("uses the explicit average-sales as-of date and includes only the two window edges", () => {
    const selectedAsOfDate = "2026-12-24";
    const stocks: Stock[] = [{ storeId: "S-1", productId: "P-1", onHand: 2, inTransit: 0, onOrder: 0, asOf: "2026-12-01" }];
    const sales: Sale[] = [
      { storeId: "S-1", productId: "P-1", soldOn: "2025-12-24", quantity: 100 },
      { storeId: "S-1", productId: "P-1", soldOn: "2025-12-25", quantity: 2 },
      { storeId: "S-1", productId: "P-1", soldOn: selectedAsOfDate, quantity: 3 },
    ];

    expect(productMetrics(product, stocks, sales, [], undefined, undefined, selectedAsOfDate, true).averageDailySales).toBe(5 / 365);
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

    expect(productMetrics(product, stocks, weeklySalesSource, weeklySalesSource, undefined, undefined, undefined, true).weeklySales).toEqual([3, 3, 4, 11, 0, 7, 8, 11, 10, 13, 12, 17]);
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
    const metrics = productMetrics(product, stocks, sales, sales, asOfDate, undefined, undefined, true) as typeof productMetrics extends (...args: never[]) => infer Result ? Result & { weeklySalesStartDates?: string[] } : never;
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

describe("product metrics sales trend fields", () => {
  it.each([false, true])("keeps the daily-sales 28-day total and twelve 7-day bars aligned when sale exists today: %s", (saleToday) => {
    const asOf = "2026-12-21";
    const sales: Sale[] = Array.from({ length: saleToday ? 85 : 84 }, (_, index) => ({ storeId: "S-1", productId: "P-1", soldOn: new Date(Date.parse(`${asOf}T00:00:00Z`) - (84 - index) * 86400000).toISOString().slice(0, 10), quantity: 1 }));
    const metrics = productMetrics(product, [], sales, sales, asOf, undefined, asOf, true, sales);
    expect(metrics.recent4WeeksSales).toBe(28);
    expect(metrics.previous4WeeksSales).toBe(28);
    expect(metrics.recent4WeeksSales).toBe(metrics.weeklySales?.slice(-4).reduce((sum, value) => sum + value, 0));
    expect(metrics.weeklySales).toEqual(Array.from({ length: 12 }, () => 7));
  });
  it.each([
    {
      name: "sums sales from both stores and returns the twelve weekly series",
      sales: [
        { storeId: "S-1", productId: "P-1", soldOn: "2026-11-10", quantity: 3 },
        { storeId: "S-2", productId: "P-1", soldOn: "2026-11-24", quantity: 4 },
        { storeId: "S-1", productId: "P-1", soldOn: "2026-12-21", quantity: 5 },
        { storeId: "S-2", productId: "P-1", soldOn: "2026-12-21", quantity: 7 },
      ] satisfies Sale[],
      asOfDate: "2026-12-21",
      expected: { recent4WeeksSales: 4, previous4WeeksSales: 3, recentWeeklySales: [0, 0, 0, 0, 0, 0, 3, 3, 7, 7, 4, 4] },
    },
  ])("$name", ({ sales, asOfDate, expected }) => {
    const stocks: Stock[] = [
      { storeId: "S-1", productId: "P-1", onHand: 2, inTransit: 0, onOrder: 0, asOf: asOfDate },
      { storeId: "S-2", productId: "P-1", onHand: 3, inTransit: 0, onOrder: 0, asOf: asOfDate },
    ];
    expect(productMetrics(product, stocks, sales, sales, asOfDate, undefined, undefined, true)).toMatchObject(expected);
  });
});
