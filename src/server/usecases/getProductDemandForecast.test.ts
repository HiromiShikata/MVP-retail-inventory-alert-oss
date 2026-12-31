import { describe, expect, it } from "vitest";
import { MemoryDeps } from "../adapter/memory";
import { forecastDailyDemand, monthlyDailyRates } from "../domain/demandPlanning";
import type { Product, Sale } from "../domain/types";
import { getProductDemandForecast } from "./getProductDemandForecast";

const asOfDate = "2026-12-24";
const product: Product = { id: "P-1", name: "商品", code: "C-1", jan: "J-1", department: "book", condition: "new", price: 100, leadTimeDays: 1, safetyStock: 1, targetStock: 4, netTrendTerm: null };
const weeks = Array.from({ length: 52 }, (_, index) => {
  const date = new Date(Date.UTC(2025, 11, 29 + index * 7));
  return { weekStart: date.toISOString().slice(0, 10), value: index < 48 ? 40 : 80, searchTerm: "商品 trend", fetchedAt: `2026-12-${String(Math.min(index + 1, 24)).padStart(2, "0")}T00:00:00.000Z` };
});
const threeWeeks = weeks.slice(-3).map((row, index) => ({ ...row, fetchedAt: `2026-12-${String(index + 1).padStart(2, "0")}T00:00:00.000Z` }));
const sales: Sale[] = [
  { storeId: "S-1", productId: "P-1", soldOn: "2026-12-01", quantity: 3 },
  { storeId: "S-2", productId: "P-1", soldOn: "2026-12-20", quantity: 7 },
];

const setup = (googleTrends: typeof weeks, seededSales: Sale[] = [], netTrendTerm: Product["netTrendTerm"] = null) => {
  const deps = new MemoryDeps(null, { googleTrends });
  deps.productsData.push({ ...product, netTrendTerm });
  deps.salesData.push(...seededSales);
  return deps;
};

describe("getProductDemandForecast", () => {
  it.each([
    {
      name: "returns zero base demand for sales history outside the 365-day window",
      seededSales: [{ storeId: "S-1", productId: "P-1", soldOn: "2025-12-24", quantity: 900 }],
    },
  ])("$name", async ({ seededSales }) => {
    const result = await getProductDemandForecast(setup([], seededSales), "P-1", asOfDate);

    expect(result.forecast.regularDaily).toBe(0);
    expect(result.forecast.correctedDaily).toBe(0);
  });

  it.each([
    {
      name: "returns noTerm when no term is registered and no trend rows exist",
      rows: [],
      seededSales: [],
      expectedTrend: { state: "noTerm" },
      expectedCorrection: { state: "noData" },
      expectedAnnualDaily: 0,
      expectedRegularDaily: 0,
    },
    {
      name: "returns notFetched when a term is registered and no trend rows exist",
      rows: [],
      seededSales: [],
      netTrendTerm: "商品 trend",
      expectedTrend: { state: "notFetched", term: "商品 trend" },
      expectedCorrection: { state: "noData" },
      expectedAnnualDaily: 0,
      expectedRegularDaily: 0,
    },
    {
      name: "applies the completed-week correction to the used demand days",
      rows: weeks,
      seededSales: sales,
      netTrendTerm: "商品 trend",
      expectedTrend: { state: "ok", term: "商品 trend", fetchedAt: weeks.at(-1)?.fetchedAt, weeks: weeks.map(({ weekStart, value }) => ({ weekStart, value })) },
      expectedCorrection: { state: "ok", factor: 70 / 80 },
      expectedAnnualDaily: forecastDailyDemand(monthlyDailyRates(sales, asOfDate)).dailyDemand,
      expectedRegularDaily: 10 / 24,
    },
    {
      name: "returns noData for only three eligible weeks",
      rows: threeWeeks,
      seededSales: [],
      netTrendTerm: "商品 trend",
      expectedTrend: { state: "noData", term: "商品 trend" },
      expectedCorrection: { state: "noData" },
      expectedAnnualDaily: 0,
      expectedRegularDaily: 0,
    },
  ])("$name", async ({ rows, seededSales, netTrendTerm, expectedTrend, expectedCorrection, expectedAnnualDaily, expectedRegularDaily }) => {
    const result = await getProductDemandForecast(setup(rows, seededSales, netTrendTerm), "P-1", asOfDate);
    expect(result.trend).toEqual(expectedTrend);
    expect(result.forecast.annualDaily).toBe(expectedAnnualDaily);
    if (expectedRegularDaily === null) expect(result.forecast.regularDaily).toBeNull();
    else expect(result.forecast.regularDaily).toBeCloseTo(expectedRegularDaily, 12);
    expect(result.forecast.correction).toEqual(expectedCorrection);
    if (expectedRegularDaily === null) expect(result.forecast.correctedDaily).toBeNull();
    else {
      const factor = result.forecast.correction.state === "ok" ? result.forecast.correction.factor : 1;
      expect(result.forecast.correctedDaily).toBeCloseTo(expectedRegularDaily * factor, 12);
    }
  });

  it("uses regularDaily for corrected demand when sales have no stored selling price", async () => {
    const result = await getProductDemandForecast(setup([], sales), "P-1", asOfDate);
    expect(result.forecast.regularDaily).toBeCloseTo(10 / 24, 12);
    expect(result.forecast.saleWeeksUnpriced).toBe(true);
    expect(result.forecast.annualDaily).not.toBeNull();
    expect(result.forecast.correctedDaily).toBeCloseTo(10 / 24, 12);
  });

  it("excludes discounted sale weeks while retaining regular priced sales", async () => {
    const pricedSales = [
      { storeId: "S-1", productId: "P-1", soldOn: "2026-12-15", quantity: 10, amount: 500 },
      { storeId: "S-1", productId: "P-1", soldOn: "2026-12-22", quantity: 5, amount: 500 },
    ];
    const result = await getProductDemandForecast(setup([], pricedSales), "P-1", asOfDate);

    expect(result.forecast.regularDaily).toBeCloseTo(5 / 17, 12);
    expect(result.forecast.correctedDaily).toBeCloseTo(5 / 17, 12);
  });
});
