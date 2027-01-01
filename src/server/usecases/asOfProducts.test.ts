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

describe("productsAsOf trend correction", () => {
  it("uses the same all-store stockout exclusion as the product demand forecast", async () => {
    const { MemoryDeps } = await import("../adapter/memory");
    const { getProductDemandForecast } = await import("./getProductDemandForecast");
    const { regularDemandDaysByMonth, salesWithinWindow } = await import("../domain/demandPlanning");
    const { trendCorrection } = await import("../domain/salesTrend");
    const asOf = "2026-12-24";
    const productWithTerm: Product = { ...product, netTrendTerm: "item" };
    const trendRows = [
      { weekStart: "2026-11-23", value: 10, searchTerm: "item", fetchedAt: "2026-12-24T00:00:00.000Z" },
      { weekStart: "2026-11-30", value: 20, searchTerm: "item", fetchedAt: "2026-12-24T00:00:00.000Z" },
      { weekStart: "2026-12-07", value: 30, searchTerm: "item", fetchedAt: "2026-12-24T00:00:00.000Z" },
      { weekStart: "2026-12-14", value: 40, searchTerm: "item", fetchedAt: "2026-12-24T00:00:00.000Z" },
      { weekStart: "2026-12-21", value: 50, searchTerm: "item", fetchedAt: "2026-12-24T00:00:00.000Z" },
    ];
    const sales: Sale[] = [
      { storeId: "S-1", productId: "P-1", soldOn: "2026-12-01", quantity: 1 },
      { storeId: "S-2", productId: "P-1", soldOn: "2026-12-15", quantity: 1 },
    ];
    const stockoutDays = ["S-1", "S-2"].map((storeId) => ({ storeId, productId: "P-1", date: "2026-12-10" }));
    const deps = new MemoryDeps(null, { googleTrends: trendRows });
    deps.productsData.push(productWithTerm);
    deps.salesData.push(...sales);
    deps.dailySalesPairs.add("S-1\u0000P-1");
    deps.dailySalesPairs.add("S-2\u0000P-1");
    deps.stockDailyData.push(...stockoutDays.map((row) => ({ ...row, onHand: 0 })));
    const detail = await getProductDemandForecast(deps, "P-1", asOf);
    const usedDays = regularDemandDaysByMonth(salesWithinWindow(sales, asOf), new Set(), asOf, ["2026-12-10"]);
    const expected = trendCorrection(trendRows, asOf, usedDays);
    const withoutStockout = trendCorrection(trendRows, asOf, regularDemandDaysByMonth(sales, new Set(), asOf));
    const listed = productsAsOf([productWithTerm], [], sales, asOf, sales, asOf, trendRows, [], true, stockoutDays)[0]!;
    const { forecastAtAsOf } = await import("../domain/asOfForecast");
    const baseline = forecastAtAsOf({ asOf, salesUpToAsOf: sales, allSales: sales, latestIngestedSoldOn: asOf, demandForecastEnabled: true }).forecastSalesQuantity;

    const expectedFactor = 25 / ((120 + 180 + 280 + 200) / 23);
    expect(expected).toEqual({ state: "ok", factor: expectedFactor, weeksUsed: 4 });
    expect(withoutStockout).not.toEqual(expected);
    expect(detail.forecast.correction).toEqual({ state: "ok", factor: expectedFactor });
    expect(listed.forecastSalesQuantity / baseline).toBeCloseTo(expectedFactor, 12);
  });
});
