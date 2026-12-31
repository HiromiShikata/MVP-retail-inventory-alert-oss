import { describe, expect, it } from "vitest";
import { recentSalesWeeklySeries } from "./salesTrend";

const sales = [
  { soldOn: "2026-09-09", quantity: 2 },
  { soldOn: "2026-09-10", quantity: 3 },
  { soldOn: "2026-10-28", quantity: 5 },
  { soldOn: "2026-10-29", quantity: 7 },
  { soldOn: "2026-11-25", quantity: 11 },
  { soldOn: "2026-11-26", quantity: 13 },
  { soldOn: "2026-12-15", quantity: 1e16 },
  { soldOn: "2026-12-15", quantity: 1 },
  { soldOn: "2026-12-15", quantity: -1e16 },
  { soldOn: "2026-12-15T09:00:00Z", quantity: 0.1 },
  { soldOn: "2026-12-15", quantity: 0.2 },
  { soldOn: "2026-12-15", quantity: 0.3 },
  { soldOn: "2026-12-23", quantity: 0 },
  { soldOn: "2026-12-24", quantity: 17 },
];

describe("recent weekly sales exact pre-optimization values", () => {
  it.each(["2026-12-23", "2026-12-30", "2026-12-23"])("preserves original-order floating additions at %s", (asOf) => {
    const expected = Array.from({ length: 12 }, (_, index) => {
      const lastDay = new Date(Date.parse(`${asOf}T00:00:00Z`) - 86400000).toISOString().slice(0, 10);
      const start = new Date(Date.parse(`${lastDay}T00:00:00Z`) + (-104 + index * 7) * 86400000).toISOString().slice(0, 10);
      const end = new Date(Date.parse(`${start}T00:00:00Z`) + 27 * 86400000).toISOString().slice(0, 10);
      return sales.filter((sale) => sale.soldOn.slice(0, 10) >= start && sale.soldOn.slice(0, 10) <= end).reduce((total, sale) => total + sale.quantity, 0);
    });
    expect(recentSalesWeeklySeries(sales, asOf)).toEqual(expected);
    expect(recentSalesWeeklySeries([], asOf)).toEqual(Array.from({ length: 12 }, () => 0));
    expect(recentSalesWeeklySeries(sales, asOf)).toEqual(expected);
  });
});
