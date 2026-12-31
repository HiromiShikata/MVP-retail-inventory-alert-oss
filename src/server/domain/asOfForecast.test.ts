import { describe, expect, it } from "vitest";
import type { Sale } from "./types";
import { forecastAtAsOf } from "./asOfForecast";
import { forecastDailyDemand, monthlyDailyRates } from "./demandPlanning";

const sale = (soldOn: string, quantity: number): Sale => ({ storeId: "S-1", productId: "P-1", soldOn, quantity });

const forecastFor = (sales: readonly Sale[], asOf: string) =>
  forecastDailyDemand(monthlyDailyRates(sales.filter((item) => item.soldOn <= asOf), asOf)).dailyDemand;

describe("forecastAtAsOf", () => {
  it.each([
    {
      name: "uses forecastDailyDemand(monthlyDailyRates(sales, asOf)) for the 90-day next-three-month window from 2026-12-25",
      input: {
        asOf: "2026-12-25",
        leadTimeDays: 2,
        latestIngestedSoldOn: "2027-03-26",
        sales: [
          sale("2026-10-01", 31),
          sale("2026-11-01", 30),
          sale("2026-12-01", 50),
          sale("2026-12-25", 99),
          sale("2026-12-26", 5),
          sale("2027-01-31", 7),
          sale("2027-03-25", 8),
          sale("2027-03-26", 100),
        ],
      },
      expectedWindowEnd: "2027-03-25",
      expectedActual: 20,
    },
    {
      name: "clamps the 90-day next-three-month window at the end of February for 2026-11-30",
      input: {
        asOf: "2026-11-30",
        leadTimeDays: 2,
        latestIngestedSoldOn: "2027-03-01",
        sales: [
          sale("2026-09-01", 30),
          sale("2026-10-01", 31),
          sale("2026-11-01", 30),
          sale("2027-02-28", 4),
          sale("2027-03-01", 100),
        ],
      },
      expectedWindowEnd: "2027-02-28",
      expectedActual: 4,
    },
  ])("$name", ({ input, expectedWindowEnd, expectedActual }) => {
    const dailyDemand = forecastFor(input.sales, input.asOf);
    const expected = {
      forecastSalesQuantity: dailyDemand * 90,
      actualSalesAfterAsOf: expectedActual,
      forecastDifference: (expectedActual - dailyDemand * 90) / (dailyDemand * 90),
    };
    expect(forecastAtAsOf(input)).toEqual(expected);
    expect(expectedWindowEnd).toBe(input.asOf === "2026-12-25" ? "2027-03-25" : "2027-02-28");
  });

  it.each([
    {
      name: "returns null when the forecast is zero",
      input: { asOf: "2026-12-25", leadTimeDays: 2, latestIngestedSoldOn: "2027-03-25", sales: [] as Sale[] },
      expected: { forecastSalesQuantity: 0, actualSalesAfterAsOf: 0, forecastDifference: null },
    },
    {
      name: "returns minus 1 when actuals are zero and the three-month window has ended",
      input: { asOf: "2026-12-25", leadTimeDays: 2, latestIngestedSoldOn: "2027-03-25", sales: [sale("2026-12-01", 25)] },
      expected: { forecastSalesQuantity: forecastFor([sale("2026-12-01", 25)], "2026-12-25") * 90, actualSalesAfterAsOf: 0, forecastDifference: -1 },
    },
    {
      name: "returns null when the three-month window extends past the latest sale",
      input: { asOf: "2026-12-25", leadTimeDays: 2, latestIngestedSoldOn: "2027-01-01", sales: [sale("2026-12-01", 25)] },
      expected: { forecastSalesQuantity: forecastFor([sale("2026-12-01", 25)], "2026-12-25") * 90, actualSalesAfterAsOf: 0, forecastDifference: null },
    },
  ])("$name", ({ input, expected }) => {
    expect(forecastAtAsOf(input)).toEqual(expected);
  });
});
