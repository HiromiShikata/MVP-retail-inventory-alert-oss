import { describe, expect, it } from "vitest";
import { hasLeadTimeObservations, monthlyDailyRates } from "./demandPlanning";

describe("monthlyDailyRates stockout handling", () => {
  it("pins the current no-stockout monthly rates", () => {
    expect(monthlyDailyRates([
      { soldOn: "2026-01-03", quantity: 31 },
      { soldOn: "2026-03-03", quantity: 62 },
    ], "2026-03-31")).toEqual([1, 0, 2]);
  });

  it("removes stockout dates from the denominator for the affected month", () => {
    expect(monthlyDailyRates([
      { soldOn: "2026-12-01", quantity: 10 },
    ], "2026-12-10", ["2026-12-02", "2026-12-03"])).toEqual([1.25]);
  });

  it("stockout days' unsold demand is compensated at the in-stock selling rate", () => {
    const inStockSales = Array.from({ length: 20 }, (_, index) => ({ soldOn: `2026-12-${String(index + 1).padStart(2, "0")}`, quantity: 1 }));
    const stockoutDates = Array.from({ length: 10 }, (_, index) => `2026-12-${String(index + 21).padStart(2, "0")}`);

    expect(monthlyDailyRates(inStockSales, "2026-12-30", stockoutDates)).toEqual([1]);
    expect(monthlyDailyRates([{ soldOn: "2026-12-30", quantity: 30 }], "2026-12-30")).toEqual([1]);
    expect(20 + stockoutDates.length * 1).toBe(30);
  });

  it("omits a month whose elapsed days are all stockout days", () => {
    expect(monthlyDailyRates([
      { soldOn: "2026-12-01", quantity: 10 },
    ], "2026-12-03", ["2026-12-01", "2026-12-02", "2026-12-03"])).toEqual([]);
  });
});

describe("hasLeadTimeObservations", () => {
  const observations = [
    { productId: "P-1", supplier: "S-1", department: "book", days: 6 },
    { productId: "P-2", supplier: "S-1", department: "book", days: 8 },
  ];

  it("reports whether leadTimeDaysFor selects an observation tier", () => {
    expect(hasLeadTimeObservations(observations, { productId: "P-1", department: "book", suppliers: [] })).toBe(true);
    expect(hasLeadTimeObservations(observations, { productId: "P-9", department: "stationery", suppliers: [] })).toBe(false);
  });
});
