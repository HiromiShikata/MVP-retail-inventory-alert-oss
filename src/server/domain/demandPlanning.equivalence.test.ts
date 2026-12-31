import { describe, expect, it } from "vitest";
import { forecastDailyDemand, monthlyDailyRates, originMonthlyDailyRates, regularDemandForecast } from "./demandPlanning";

const datesFrom = (start: string, count: number) => Array.from({ length: count }, (_, index) =>
  new Date(Date.parse(`${start}T00:00:00Z`) + index * 86400000).toISOString().slice(0, 10));

const scenarios = [
  { name: "production window", start: "2026-03-24", days: 274, asOf: "2026-12-23" },
  { name: "leap day", start: "2023-03-01", days: 366, asOf: "2024-02-29" },
  { name: "year boundary", start: "2024-12-01", days: 410, asOf: "2026-01-01" },
  { name: "partial month", start: "2026-05-19", days: 8, asOf: "2026-05-25" },
];

describe("forecast exact pre-optimization results", () => {
  for (const scenario of scenarios) {
    it(scenario.name, () => {
      const dates = datesFrom(scenario.start, scenario.days);
      const sales = dates.map((soldOn, index) => ({ soldOn, quantity: index % 5 === 0 ? 0 : (index % 7 + 1) / 3 }));
      const sparse = sales.filter((_, index) => index % 17 === 0);
      const saleWeeks = new Set(dates.filter((date, index) => Math.floor(index / 7) % 5 === 0 && new Date(`${date}T00:00:00Z`).getUTCDay() === 1));
      expect(saleWeeks.size).toBeGreaterThan(0);
      const exclusions = dates.filter((_, index) => index % 11 === 0);
      const before = JSON.stringify({ sales, saleWeeks: [...saleWeeks], exclusions });
      const results = [sales, sparse, sales.map((sale) => ({ ...sale, quantity: 0 })), []].map((input) => ({
        enabled: regularDemandForecast(input, saleWeeks, scenario.asOf, exclusions),
        noSaleWeeks: regularDemandForecast(input, new Set(), scenario.asOf),
        monthly: monthlyDailyRates(input, scenario.asOf, exclusions),
        disabled: forecastDailyDemand(originMonthlyDailyRates(input, scenario.asOf)),
      }));
      expect(results).toMatchSnapshot();
      expect(JSON.stringify({ sales, saleWeeks: [...saleWeeks], exclusions })).toBe(before);
      expect(regularDemandForecast(sales, saleWeeks, scenario.asOf, exclusions)).toEqual(results[0].enabled);
    });
  }
  it("handles complete sale exclusions and a fully excluded month exactly", () => {
    const asOf = "2026-12-23";
    const weeks = new Set(datesFrom("2025-12-22", 371).filter((date) => new Date(`${date}T00:00:00Z`).getUTCDay() === 1));
    expect(regularDemandForecast([{ soldOn: asOf, quantity: 1 }], weeks, asOf)).toBeNull();
    const sales = [{ soldOn: "2026-11-01", quantity: 7 }, { soldOn: asOf, quantity: 3 }];
    expect(regularDemandForecast(sales, new Set(), asOf, datesFrom("2026-11-01", 30))).toMatchSnapshot();
  });
});
