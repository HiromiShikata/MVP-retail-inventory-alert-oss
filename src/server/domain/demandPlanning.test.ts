import { describe, expect, it } from "vitest";
import {
  dailyDemandStandardDeviation,
  forecastDailyDemand,
  daysInMonthOf,
  leadTimeStandardDeviationDaysFor,
  salesWindowStartDate,
  salesWithinWindow,
  soldUnitsStockDays,
  SALES_WINDOW_DAYS,
  leadTimeDaysFor,
  monthlyDailyRates,
  normalQuantile,
  reorderAlertKinds,
  reorderPointFor,
  rootMeanSquareError,
  safetyStockFor,
  sesForecast,
  stagnationDecision,
  stagnationFence,
  targetStockFor,
  tsbForecast,
  demandPlanningDefaults,
} from "./demandPlanning";

const closeTo = (actual: number, expected: number, digits = 9) => expect(actual).toBeCloseTo(expected, digits);

describe("normalQuantile", () => {
  it.each([
    [0.5, 0],
    [0.95, 1.6448536269514715],
    [0.975, 1.959963984540054],
  ])("returns the standard normal quantile of %s", (p, expected) => {
    closeTo(normalQuantile(p), expected, 6);
  });
});

describe("rootMeanSquareError", () => {
  it.each([
    [[3, -4], Math.sqrt(12.5)],
    [[0, 0, 0], 0],
    [[], 0],
  ])("computes the root mean square of forecast errors %j", (errors, expected) => {
    closeTo(rootMeanSquareError(errors), expected);
  });
});

describe("sesForecast (simple exponential smoothing, alpha 0.5)", () => {
  it("predicts each period from the previous level and returns the next-period level", () => {
    const result = sesForecast([10, 20, 30], 0.5);
    expect(result.predictions).toEqual([10, 10, 15]);
    closeTo(result.next, 22.5);
  });
});

describe("tsbForecast (Teunter-Syntetos-Babai, alpha 0.5, beta 0.5)", () => {
  it("uses the initial size and probability, then updates them per period", () => {
    const result = tsbForecast([0, 0, 4, 0, 6], 0.5, 0.5);
    const expected = [2, 1, 0.5, 2.475, 1.2375];
    expect(result.predictions).toHaveLength(expected.length);
    result.predictions.forEach((value, index) => closeTo(value, expected[index]));
    closeTo(result.next, 3.346875);
  });
});

describe("forecastDailyDemand", () => {
  it.each([
    {
      name: "intermittent monthly series is forecast with TSB",
      series: [0, 0, 4, 0, 6],
      method: "tsb",
      dailyDemand: 2.09015196,
      rmse: 2.7769250967363166,
    },
    {
      name: "smooth series is forecast with SES",
      series: [5, 5, 5, 5],
      method: "ses",
      dailyDemand: 5,
      rmse: 0,
    },
    {
      name: "series with no sales is forecast with TSB as zero demand",
      series: [0, 0, 0],
      method: "tsb",
      dailyDemand: 0,
      rmse: 0,
    },
  ] as const)("$name", ({ series, method, dailyDemand, rmse }) => {
    const result = forecastDailyDemand([...series]);
    expect(result.method).toBe(method);
    closeTo(result.dailyDemand, dailyDemand);
    closeTo(result.rmse, rmse);
  });
});

describe("safetyStockFor and the reorder point and target", () => {
  it("safety stock uses the object-parameter contract", () => {
    closeTo(safetyStockFor({
      zValue: normalQuantile(0.95),
      dailyDemandStandardDeviation: 2,
      dailyDemand: 0,
      reviewPeriodDays: 7,
      leadTimeDays: 5,
      leadTimeStandardDeviationDays: 0,
    }), 11.395880211575571, 6);
  });

  it.each([
    { dailyDemand: 3, review: 7, lead: 5, safety: 10, rop: 46, target: 67 },
    { dailyDemand: 0, review: 7, lead: 5, safety: 0, rop: 0, target: 0 },
  ])("reorder point = demand over (review + lead) + safety; target = reorder point + demand over review ($dailyDemand/day)", ({ dailyDemand, review, lead, safety, rop, target }) => {
    const reorderPoint = reorderPointFor(dailyDemand, review, lead, safety);
    expect(reorderPoint).toBe(rop);
    expect(targetStockFor(reorderPoint, dailyDemand, review)).toBe(target);
  });
});

describe("daysInMonthOf", () => {
  it.each([
    { name: "counts a 31-day month", isoDate: "2026-01-15", expected: 31 },
    { name: "counts February in a common year", isoDate: "2025-02-15", expected: 28 },
    { name: "counts February in a leap year", isoDate: "2024-02-15", expected: 29 },
    { name: "counts a 30-day month", isoDate: "2026-04-15", expected: 30 },
  ])("$name", ({ isoDate, expected }) => {
    expect(daysInMonthOf(isoDate)).toBe(expected);
  });
});

describe("dailyDemandStandardDeviation", () => {
  it.each([
    { monthlyRateRmse: 2, daysInMonth: 31, expected: 2 * Math.sqrt(31) },
    { monthlyRateRmse: 0, daysInMonth: 29, expected: 0 },
  ])("converts monthly daily-rate RMSE to daily standard deviation", ({ monthlyRateRmse, daysInMonth, expected }) => {
    closeTo(dailyDemandStandardDeviation(monthlyRateRmse, daysInMonth), expected);
  });
});

describe("leadTimeStandardDeviationDaysFor", () => {
  it.each([
    {
      name: "uses product-tier observations and ignores non-positive days",
      observations: [
        { productId: "P-1", supplier: "S-A", department: "book", days: 4 },
        { productId: "P-1", supplier: "S-A", department: "book", days: 6 },
        { productId: "P-1", supplier: "S-A", department: "book", days: 10 },
        { productId: "P-1", supplier: "S-A", department: "book", days: 0 },
        { productId: "P-1", supplier: "S-A", department: "book", days: -2 },
      ],
      subject: { productId: "P-1", department: "book", suppliers: ["S-A"] },
      expected: Math.sqrt(28 / 3),
    },
    {
      name: "falls back to supplier-tier observations",
      observations: [
        { productId: "P-2", supplier: "S-B", department: "book", days: 5 },
        { productId: "P-3", supplier: "S-B", department: "book", days: 9 },
      ],
      subject: { productId: "P-1", department: "book", suppliers: ["S-B"] },
      expected: Math.sqrt(8),
    },
    {
      name: "falls back to department-tier observations",
      observations: [
        { productId: "P-2", supplier: "S-B", department: "book", days: 4 },
        { productId: "P-3", supplier: "S-C", department: "book", days: 8 },
      ],
      subject: { productId: "P-1", department: "book", suppliers: ["S-Z"] },
      expected: Math.sqrt(8),
    },
    {
      name: "returns zero for fewer than two observations in the selected tier",
      observations: [{ productId: "P-1", supplier: "S-A", department: "book", days: 4 }],
      subject: { productId: "P-1", department: "book", suppliers: ["S-A"] },
      expected: 0,
    },
    {
      name: "returns zero when no tier has observations",
      observations: [],
      subject: { productId: "P-9", department: "stationery", suppliers: [] },
      expected: 0,
    },
  ])("$name", ({ observations, subject, expected }) => {
    closeTo(leadTimeStandardDeviationDaysFor(observations, subject), expected);
  });
});

describe("safetyStockFor variability formula", () => {
  it.each([
    {
      name: "reduces to demand variability when lead-time variability is zero",
      input: { zValue: 1.645, dailyDemandStandardDeviation: 2, dailyDemand: 7, reviewPeriodDays: 7, leadTimeDays: 5, leadTimeStandardDeviationDays: 0 },
      expected: 1.645 * 2 * Math.sqrt(12),
    },
    {
      name: "reduces to lead-time variability when demand variability is zero",
      input: { zValue: 1.645, dailyDemandStandardDeviation: 0, dailyDemand: 10, reviewPeriodDays: 7, leadTimeDays: 5, leadTimeStandardDeviationDays: 3 },
      expected: 49.35,
    },
    {
      name: "combines demand and lead-time variability",
      input: { zValue: 2, dailyDemandStandardDeviation: 3, dailyDemand: 4, reviewPeriodDays: 2, leadTimeDays: 5, leadTimeStandardDeviationDays: 1.5 },
      expected: 2 * Math.sqrt(99),
    },
  ])("$name", ({ input, expected }) => {
    closeTo(safetyStockFor(input), expected);
  });
});

describe("leadTimeDaysFor", () => {
  const observations = [
    { productId: "P-1", supplier: "S-A", department: "book", days: 4 },
    { productId: "P-1", supplier: "S-A", department: "book", days: 6 },
    { productId: "P-1", supplier: "S-A", department: "book", days: 10 },
    { productId: "P-2", supplier: "S-B", department: "book", days: 5 },
    { productId: "P-3", supplier: "S-C", department: "game", days: 9 },
  ];
  it.each([
    { name: "uses the product median when the product has observations", subject: { productId: "P-1", department: "book", suppliers: ["S-B"] }, expected: 6 },
    { name: "falls back to the supplier median before the department median", subject: { productId: "P-9", department: "book", suppliers: ["S-B"] }, expected: 5 },
    { name: "falls back to the department median when the supplier has no observations", subject: { productId: "P-9", department: "book", suppliers: ["S-Z"] }, expected: 5.5 },
    { name: "falls back to the code default when nothing matches", subject: { productId: "P-9", department: "stationery", suppliers: [] }, expected: 7 },
  ])("$name", ({ subject, expected }) => {
    expect(leadTimeDaysFor(observations, subject, 7)).toBe(expected);
  });
});

describe("monthlyDailyRates", () => {
  it.each([
    { name: "averages each full calendar month per day and fills months without sales with zero", sales: [{ soldOn: "2026-01-01", quantity: 31 }, { soldOn: "2026-03-01", quantity: 62 }], asOfDate: "2026-03-31", expected: [1, 0, 2] },
    { name: "divides the as-of month by the days elapsed so far", sales: [{ soldOn: "2026-03-01", quantity: 62 }], asOfDate: "2026-03-10", expected: [6.2] },
    { name: "keeps trailing months without sales as zero so that stopped demand is visible", sales: [{ soldOn: "2026-01-01", quantity: 31 }], asOfDate: "2026-03-31", expected: [1, 0, 0] },
    { name: "returns an empty series when there are no sales", sales: [], asOfDate: "2026-03-31", expected: [] },
  ])("$name", ({ sales, asOfDate, expected }) => {
    const rates = monthlyDailyRates(sales, asOfDate);
    expect(rates).toHaveLength(expected.length);
    rates.forEach((rate, index) => closeTo(rate, expected[index]));
  });
});

describe("monthlyDailyRates pins for history shorter than the sales window", () => {
  it.each([
    { name: "starts at the first sale month and divides it by its full length", sales: [{ soldOn: "2026-03-10", quantity: 31 }], asOfDate: "2026-04-20", expected: [1, 0] },
    { name: "counts a single month up to the as-of day", sales: [{ soldOn: "2026-02-03", quantity: 28 }, { soldOn: "2026-02-20", quantity: 28 }], asOfDate: "2026-02-28", expected: [2] },
  ])("$name", ({ sales, asOfDate, expected }) => {
    const rates = monthlyDailyRates(sales, asOfDate);
    expect(rates).toHaveLength(expected.length);
    rates.forEach((rate, index) => closeTo(rate, expected[index]));
  });
});

describe("sales window of the last 365 days", () => {
  it("has 365 days and starts on the as-of date minus 364 days", () => {
    expect(SALES_WINDOW_DAYS).toBe(365);
    expect(salesWindowStartDate("2026-12-24")).toBe("2025-12-25");
    expect(salesWindowStartDate("2026-03-01")).toBe("2025-03-02");
  });

  it.each([
    { name: "keeps the boundary day as-of minus 364 days", soldOn: "2025-12-25", asOfDate: "2026-12-24", included: true },
    { name: "drops the day as-of minus 365 days", soldOn: "2025-12-24", asOfDate: "2026-12-24", included: false },
    { name: "keeps the as-of day itself", soldOn: "2026-12-24", asOfDate: "2026-12-24", included: true },
    { name: "drops a sale dated after the as-of day", soldOn: "2026-12-25", asOfDate: "2026-12-24", included: false },
    { name: "drops a sale three years old", soldOn: "2023-12-24", asOfDate: "2026-12-24", included: false },
  ])("$name", ({ soldOn, asOfDate, included }) => {
    const kept = salesWithinWindow([{ soldOn, quantity: 1 }], asOfDate);
    expect(kept.length).toBe(included ? 1 : 0);
  });

  it.each([
    { name: "empty window gives no stock days", onHand: 10, soldUnits: 0, expected: null },
    { name: "no stock gives no stock days", onHand: 0, soldUnits: 365, expected: null },
    { name: "one year of sales gives stock in days", onHand: 30, soldUnits: 365, expected: 30 },
    { name: "rounds to the nearest day", onHand: 10, soldUnits: 100, expected: 37 },
  ])("sold-out days: $name", ({ onHand, soldUnits, expected }) => {
    expect(soldUnitsStockDays(onHand, soldUnits)).toBe(expected);
  });

  it.each([
    {
      name: "sales older than the window do not change the monthly rates",
      sales: [{ soldOn: "2024-06-01", quantity: 1000 }, { soldOn: "2025-01-31", quantity: 1000 }, { soldOn: "2026-01-10", quantity: 31 }],
      asOfDate: "2026-01-31",
      expected: [1],
    },
    {
      name: "the boundary day counts and the day before it does not",
      sales: [{ soldOn: "2025-01-31", quantity: 1000 }, { soldOn: "2025-02-01", quantity: 28 }],
      asOfDate: "2026-01-31",
      expected: [1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    },
    {
      name: "a window with no sales gives an empty series, as a product with no sales does",
      sales: [{ soldOn: "2024-06-01", quantity: 1000 }],
      asOfDate: "2026-01-31",
      expected: [],
    },
    {
      name: "history shorter than the window starts at its first sale month",
      sales: [{ soldOn: "2026-03-10", quantity: 31 }],
      asOfDate: "2026-04-20",
      expected: [1, 0],
    },
    {
      name: "no sales on or before the as-of day gives an empty series",
      sales: [{ soldOn: "2026-05-01", quantity: 31 }],
      asOfDate: "2026-04-20",
      expected: [],
    },
  ])("$name", ({ sales, asOfDate, expected }) => {
    const rates = monthlyDailyRates(sales, asOfDate);
    expect(rates).toHaveLength(expected.length);
    rates.forEach((rate, index) => closeTo(rate, expected[index]));
  });

  it.each([
    { name: "forecast", pick: (series: number[]) => forecastDailyDemand(series).dailyDemand },
    { name: "reorder point", pick: (series: number[]) => reorderPointFor(forecastDailyDemand(series).dailyDemand, 7, 7, 0) },
  ])("$name is unchanged when sales older than 365 days are added", ({ pick }) => {
    const recent = [{ soldOn: "2026-01-05", quantity: 31 }, { soldOn: "2026-02-03", quantity: 10 }];
    const old = [{ soldOn: "2024-01-05", quantity: 500 }, { soldOn: "2025-02-20", quantity: 500 }];
    const asOfDate = "2026-02-20";
    expect(pick(monthlyDailyRates([...recent, ...old], asOfDate))).toBeCloseTo(pick(monthlyDailyRates(recent, asOfDate)), 9);
  });
});

describe("stagnationDecision", () => {
  it.each([
    { name: "no stock is never stagnant", onHand: 0, dailyDemand: 1, thresholdDays: 30, expected: false },
    { name: "stock with no forecast demand under ten units is not stagnant", onHand: 9, dailyDemand: 0, thresholdDays: 60, expected: false },
    { name: "stock with no forecast demand from ten units is stagnant", onHand: 10, dailyDemand: 0, thresholdDays: 60, expected: true },
    { name: "stock with no forecast demand from ten units is stagnant", onHand: 10, dailyDemand: 0, thresholdDays: 60, expected: true },
    { name: "cover beyond the stagnation threshold is stagnant", onHand: 61, dailyDemand: 1, thresholdDays: demandPlanningDefaults.stagnationDays, expected: true },
    { name: "cover at the stagnation threshold is not stagnant", onHand: 60, dailyDemand: 1, thresholdDays: demandPlanningDefaults.stagnationDays, expected: false },
    { name: "cover beyond the return deadline days is stagnant", onHand: 11, dailyDemand: 1, thresholdDays: 10, expected: true },
    { name: "cover at the return deadline days is not stagnant", onHand: 10, dailyDemand: 1, thresholdDays: 10, expected: false },
    { name: "zero stock is not stagnant", onHand: 0, dailyDemand: 1, thresholdDays: 30, expected: false },
  ])("$name", ({ onHand, dailyDemand, thresholdDays, expected }) => {
    expect(stagnationDecision({ onHand, dailyDemand, thresholdDays })).toBe(expected);
  });
});

describe("reorderAlertKinds", () => {
  it.each([
    { name: "cover below lead time and effective stock below reorder point raise both", onHand: 5, inTransit: 0, onOrder: 0, dailyDemand: 2, leadTimeDays: 3, reorderPoint: 20, expected: ["shortage-risk", "reorder-point-breach"] },
    { name: "shortage risk counts on-hand and on-order stock and not in-transit stock", onHand: 1, inTransit: 5, onOrder: 0, dailyDemand: 2, leadTimeDays: 3, reorderPoint: 10, expected: ["shortage-risk", "reorder-point-breach"] },
    { name: "on-order stock covers the shortage lead time and raises no shortage risk", onHand: 2, inTransit: 0, onOrder: 5, dailyDemand: 2, leadTimeDays: 3, reorderPoint: 0, expected: [] },
    { name: "effective inventory equal to the reorder point does not breach", onHand: 1, inTransit: 4, onOrder: 5, dailyDemand: 0, leadTimeDays: 3, reorderPoint: 10, expected: [] },
    { name: "no forecast demand raises neither", onHand: 0, inTransit: 0, onOrder: 0, dailyDemand: 0, leadTimeDays: 3, reorderPoint: 0, expected: [] },
    { name: "healthy stock raises neither", onHand: 30, inTransit: 0, onOrder: 0, dailyDemand: 2, leadTimeDays: 3, reorderPoint: 20, expected: [] },
  ])("$name", ({ onHand, inTransit, onOrder, dailyDemand, leadTimeDays, reorderPoint, expected }) => {
    expect(reorderAlertKinds({ onHand, inTransit, onOrder, dailyDemand, leadTimeDays, reorderPoint })).toEqual(expected);
  });
});

describe("stagnationFence", () => {
  it.each([
    { name: "fewer than four values give no fence", values: [1, 2, 3], expected: null },
    { name: "four values use the third quartile plus 1.5 times the interquartile range", values: [1, 2, 3, 4], expected: 5.5 },
    { name: "an extreme value above the fence does not move the quartiles", values: [10, 12, 14, 16, 300], expected: 22 },
  ])("$name", ({ values, expected }) => {
    expect(stagnationFence(values)).toBe(expected);
  });
});

describe("monthlyDailyRates 365-day boundary", () => {
  it("counts only the days inside the first partial month", () => {
    const rates = monthlyDailyRates([{ soldOn: "2025-12-25", quantity: 7 }], "2026-12-24");
    expect(rates).toEqual([1, ...Array(12).fill(0)]);
  });
});

describe("monthlyDailyRates with excluded days", () => {
  it.each([
    {
      name: "keeps the existing result when no excluded-days argument is supplied",
      sales: [{ soldOn: "2026-01-01", quantity: 31 }, { soldOn: "2026-03-01", quantity: 62 }],
      asOfDate: "2026-03-31",
      expected: [1, 0, 2],
    },
    {
      name: "keeps sales on a stockout day while excluding it from elapsed days",
      sales: [{ soldOn: "2026-03-01", quantity: 62 }, { soldOn: "2026-03-02", quantity: 31 }],
      asOfDate: "2026-03-10",
      excludedDays: new Set(["2026-03-01"]),
      expected: [93 / 9],
    },
    {
      name: "omits a month when every elapsed day is excluded",
      sales: [{ soldOn: "2026-03-01", quantity: 62 }],
      asOfDate: "2026-03-10",
      excludedDays: new Set(Array.from({ length: 31 }, (_, index) => `2026-03-${String(index + 1).padStart(2, "0")}`)),
      expected: [],
    },
  ])("$name", ({ sales, asOfDate, excludedDays, expected }) => {
    const rates = monthlyDailyRates(sales, asOfDate, excludedDays);
    expect(rates).toHaveLength(expected.length);
    rates.forEach((rate, index) => closeTo(rate, expected[index]));
  });
});
