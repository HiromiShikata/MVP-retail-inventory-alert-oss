import { describe, expect, it } from "vitest";
import {
  RECENT_SALES_WINDOW_DAYS,
  previousRecentSalesSum,
  recentSalesSum,
  recentSalesWeeklySeries,
  saleWeekState,
  trendCorrection,
  weekStartOf,
} from "./salesTrend";
import { regularDemandDaysByMonth, regularDemandForecast } from "./demandPlanning";

describe("sales trend constants and windows", () => {
  it("uses a 28-day recent-sales window", () => {
    expect(RECENT_SALES_WINDOW_DAYS).toBe(28);
  });

  it.each([
    {
      name: "includes both recent boundaries and excludes older and future sales",
      sales: [
        { soldOn: "2026-01-03", quantity: 1 },
        { soldOn: "2026-01-04", quantity: 2 },
        { soldOn: "2026-01-31", quantity: 3 },
        { soldOn: "2026-02-01", quantity: 4 },
      ],
      asOfDate: "2026-01-31",
      expected: 3,
    },
    {
      name: "returns zero when no sale is in the recent window",
      sales: [{ soldOn: "2025-12-01", quantity: 7 }],
      asOfDate: "2026-01-31",
      expected: 0,
    },
  ])("recentSalesSum $name", ({ sales, asOfDate, expected }) => {
    expect(recentSalesSum(sales, asOfDate)).toBe(expected);
  });

  it.each([
    {
      name: "includes the 56th through 28th days before as-of",
      sales: [
        { soldOn: "2025-12-07", quantity: 1 },
        { soldOn: "2025-12-08", quantity: 2 },
        { soldOn: "2026-01-03", quantity: 3 },
        { soldOn: "2026-01-04", quantity: 4 },
        { soldOn: "2026-01-05", quantity: 5 },
      ],
      asOfDate: "2026-01-31",
      expected: 3,
    },
    {
      name: "excludes the recent-window first day from the previous window",
      sales: [
        { soldOn: "2026-01-04", quantity: 100 },
        { soldOn: "2026-01-03", quantity: 7 },
      ],
      asOfDate: "2026-01-31",
      expected: 0,
    },
    {
      name: "returns zero when no sale is in the previous window",
      sales: [{ soldOn: "2026-01-04", quantity: 7 }],
      asOfDate: "2026-01-31",
      expected: 0,
    },
  ])("previousRecentSalesSum $name", ({ sales, asOfDate, expected }) => {
    expect(previousRecentSalesSum(sales, asOfDate)).toBe(expected);
  });

  it("returns twelve oldest-to-newest rolling weekly windows", () => {
    const sales = [
      { soldOn: "2026-09-10", quantity: 1 },
      { soldOn: "2026-10-01", quantity: 2 },
      { soldOn: "2026-10-08", quantity: 4 },
      { soldOn: "2026-10-15", quantity: 8 },
      { soldOn: "2026-10-22", quantity: 16 },
      { soldOn: "2026-10-29", quantity: 32 },
      { soldOn: "2026-11-05", quantity: 64 },
      { soldOn: "2026-11-12", quantity: 128 },
      { soldOn: "2026-11-19", quantity: 256 },
      { soldOn: "2026-11-26", quantity: 512 },
      { soldOn: "2026-12-03", quantity: 1024 },
      { soldOn: "2026-12-10", quantity: 2048 },
      { soldOn: "2026-12-17", quantity: 4096 },
      { soldOn: "2026-12-24", quantity: 8192 },
    ];
    const asOfDate = "2026-12-24";
    const expected = [3, 6, 14, 30, 60, 120, 240, 480, 960, 1920, 3840, 7680];
    expect(recentSalesWeeklySeries(sales, asOfDate)).toEqual(expected);
    expect(recentSalesWeeklySeries(sales, asOfDate)).toHaveLength(12);
    expect(recentSalesWeeklySeries(sales, asOfDate)[11]).toBe(recentSalesSum(sales, asOfDate));
  });
});

describe("recentSalesWeeklySeries prior-day boundaries", () => {
  it("aligns the four-week total and all twelve seven-day bars through the prior day", () => {
    const asOf = "2026-12-21";
    const sales = Array.from({ length: 85 }, (_, index) => ({ soldOn: new Date(Date.parse(`${asOf}T00:00:00Z`) - (84 - index) * 86400000).toISOString().slice(0, 10), quantity: 1 }));
    expect(recentSalesWeeklySeries(sales, asOf)).toEqual([7, 14, 21, 28, 28, 28, 28, 28, 28, 28, 28, 28]);
    expect(recentSalesSum(sales, asOf)).toBe(28);
    expect(previousRecentSalesSum(sales, asOf)).toBe(28);
  });
});

describe("trendCorrection", () => {
  const asOfDate = "2026-03-10";
  const dateAt = (year: number, month: number, day: number): string => new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10);
  const daysBetween = (start: string, count: number): string[] => Array.from({ length: count }, (_, index) => {
    const date = new Date(Date.parse(`${start}T00:00:00Z`) + index * 86400000);
    return date.toISOString().slice(0, 10);
  });
  const januaryDays = daysBetween("2026-01-01", 31);
  const februaryDays = daysBetween("2026-02-01", 28);
  const weeklyValues = (values: readonly number[]) => values.map((value, index) => ({
    weekStart: dateAt(2025, 12, 29 + index * 7),
    value,
  }));
  const marchDaysThrough = (lastDay: number): string[] => daysBetween("2026-03-01", lastDay);
  const risingValues = [10, 12, 14, 16, 18, 20, 22, 24, 26, 28];
  const noExclusions = [januaryDays, februaryDays];
  const excludedDays = [januaryDays, februaryDays.filter((day) => day !== "2026-02-03" && !(day >= "2026-02-09" && day <= "2026-02-15"))];
  const factorOf = trendCorrection as unknown as (
    weeks: readonly { weekStart: string; value: number }[],
    asOfDate: string,
    usedDaysByMonth: readonly (readonly string[])[],
  ) => { state: "ok"; factor: number; weeksUsed: number } | { state: "noData" };

  const cases: { name: string; asOf?: string; weeks: readonly { weekStart: string; value: number }[]; usedDaysByMonth: readonly (readonly string[])[]; expected: number }[] = [
    { name: "A flat", weeks: weeklyValues(Array(10).fill(10)), usedDaysByMonth: noExclusions, expected: 1 },
    { name: "B rising", weeks: weeklyValues([10, 12, 14, 16, 18, 20, 22, 24, 26, 28]), usedDaysByMonth: noExclusions, expected: 1.567466050274487 },
    { name: "C excluded", weeks: weeklyValues([10, 12, 14, 16, 18, 20, 22, 24, 26, 28]), usedDaysByMonth: excludedDays, expected: 1.5599210981844531 },
    { name: "D gap", weeks: weeklyValues([10, 12, 14, 16, 18, 20, 22, 24, 26, 28]).filter((_, index) => index !== 5), usedDaysByMonth: noExclusions, expected: 1 },
    { name: "E short", weeks: weeklyValues([10, 12, 14]), usedDaysByMonth: noExclusions, expected: 1 },
    { name: "F cap", weeks: weeklyValues([1, 1, 1, 1, 1, 1, 1, 1, 1, 50]), usedDaysByMonth: noExclusions, expected: 2 },
    { name: "G zero", weeks: weeklyValues(Array(10).fill(0)), usedDaysByMonth: noExclusions, expected: 1 },
    { name: "H missing", weeks: weeklyValues(Array(10).fill(10)).slice(1), usedDaysByMonth: noExclusions, expected: 1 },
    { name: "I in-progress week used", weeks: weeklyValues([...risingValues, 30]), usedDaysByMonth: [januaryDays, februaryDays, marchDaysThrough(10)], expected: 1.3587364877726236 },
    { name: "J in-progress week row absent", weeks: weeklyValues(risingValues), usedDaysByMonth: [januaryDays, februaryDays, marchDaysThrough(10)], expected: 1.365415350540503 },
    { name: "K days after the last fetched week", weeks: weeklyValues(risingValues.slice(0, 9)), usedDaysByMonth: [januaryDays, februaryDays, marchDaysThrough(10)], expected: 1.2806630401313763 },
    { name: "L last completed week ends 14 days before as-of", asOf: "2026-03-22", weeks: weeklyValues(risingValues), usedDaysByMonth: [januaryDays, februaryDays, marchDaysThrough(22)], expected: 1.365415350540503 },
    { name: "M last completed week ends 15 days before as-of", asOf: "2026-03-23", weeks: weeklyValues(risingValues), usedDaysByMonth: [januaryDays, februaryDays, marchDaysThrough(23)], expected: 1 },
    { name: "N last completed week ends 15 days before as-of with every used day fetched", asOf: "2026-03-23", weeks: weeklyValues(risingValues), usedDaysByMonth: [januaryDays, februaryDays, marchDaysThrough(8)], expected: 1 },
  ];

  it("matches the reference correction factors", () => {
    for (const { asOf, weeks, usedDaysByMonth, expected } of cases) {
      const result = factorOf(weeks, asOf ?? asOfDate, usedDaysByMonth);
      expect.soft(Math.abs((result.state === "ok" ? result.factor : 1) - expected)).toBeLessThanOrEqual(1e-9);
    }
  });
});

describe("saleWeekState", () => {
  it.each([
    { name: "marks missing amount as unpriced", week: { quantity: 3, amount: null }, listPrice: 10, expected: "unpriced" },
    { name: "marks zero quantity as regular", week: { quantity: 0, amount: 0 }, listPrice: 10, expected: "regular" },
    { name: "marks a lower average price as sale", week: { quantity: 2, amount: 18 }, listPrice: 10, expected: "sale" },
    { name: "marks an equal average price as regular", week: { quantity: 2, amount: 20 }, listPrice: 10, expected: "regular" },
    { name: "marks a higher average price as regular", week: { quantity: 2, amount: 22 }, listPrice: 10, expected: "regular" },
  ])("$name", ({ week, listPrice, expected }) => {
    expect(saleWeekState(week, listPrice)).toBe(expected);
  });
});

describe("weekStartOf", () => {
  it.each([
    ["2026-12-24", "2026-12-21"],
    ["2026-12-21", "2026-12-21"],
    ["2026-12-27", "2026-12-21"],
  ])("returns the Monday on or before %s", (isoDate, expected) => {
    expect(weekStartOf(isoDate)).toBe(expected);
  });
});

describe("regularDemandForecast", () => {
  const regularWeeks = Array.from({ length: 53 }, (_, index) => {
    const date = new Date(Date.UTC(2025, 11, 22 + index * 7));
    return { weekStart: date.toISOString().slice(0, 10), state: "regular" as const };
  }).filter(({ weekStart }) => weekStart !== "2026-11-30");

  it.each([
    {
      name: "excludes sale weeks from both quantity and day count",
      sales: [{ soldOn: "2026-12-01", quantity: 10 }, { soldOn: "2026-12-02", quantity: 5 }, { soldOn: "2026-12-22", quantity: 7 }],
      weekStates: [...regularWeeks, { weekStart: "2026-11-30", state: "sale" as const }],
      asOfDate: "2026-12-24",
      expected: 7 / 18,
    },
    {
      name: "counts unpriced weeks as regular weeks",
      sales: [{ soldOn: "2026-12-01", quantity: 10 }, { soldOn: "2026-12-02", quantity: 5 }],
      weekStates: [...regularWeeks, { weekStart: "2026-11-23", state: "unpriced" as const }],
      asOfDate: "2026-12-24",
      expected: 15 / 24,
    },
    {
      name: "excludes a sale week while counting unpriced weeks as regular",
      sales: [{ soldOn: "2026-12-01", quantity: 10 }, { soldOn: "2026-12-02", quantity: 5 }, { soldOn: "2026-12-22", quantity: 7 }],
      weekStates: [...regularWeeks, { weekStart: "2026-11-30", state: "sale" as const }, { weekStart: "2026-11-23", state: "unpriced" as const }],
      asOfDate: "2026-12-24",
      expected: 7 / 18,
    },
    {
      name: "ignores sales before the 365-day window",
      sales: [{ soldOn: "2025-12-24", quantity: 4 }, { soldOn: "2026-12-01", quantity: 10 }, { soldOn: "2026-12-02", quantity: 5 }, { soldOn: "2026-12-22", quantity: 7 }],
      weekStates: [...regularWeeks, { weekStart: "2026-11-30", state: "sale" as const }],
      asOfDate: "2026-12-24",
      expected: 7 / 18,
    },
    {
      name: "returns null when all window days are in sale weeks",
      sales: [{ soldOn: "2026-12-24", quantity: 1 }],
      weekStates: Array.from({ length: 53 }, (_, index) => ({ weekStart: new Date(Date.UTC(2025, 11, 22 + index * 7)).toISOString().slice(0, 10), state: "sale" as const })),
      asOfDate: "2026-12-24",
      expected: null,
    },
    {
      name: "returns null when the window has no sales",
      sales: [{ soldOn: "2025-12-24", quantity: 1 }],
      weekStates: regularWeeks,
      asOfDate: "2026-12-24",
      expected: 0,
    },
  ])("$name", ({ sales, weekStates, asOfDate, expected }) => {
    expect(regularDemandForecast(sales, new Set(weekStates.filter((week) => week.state === "sale").map((week) => week.weekStart)), asOfDate)?.dailyDemand ?? null).toBe(expected);
  });
});

describe("regularDemandDaysByMonth", () => {
  it.each([
    { name: "drops an excluded stockout day from the days used for the trend", stockoutDays: ["2026-12-20"], expectedDayCount: 23, expectedHasStockoutDay: false },
    { name: "keeps every elapsed day when no stockout day is excluded", stockoutDays: [], expectedDayCount: 24, expectedHasStockoutDay: true },
  ])("$name", ({ stockoutDays, expectedDayCount, expectedHasStockoutDay }) => {
    const sales = [{ soldOn: "2026-12-01", quantity: 3 }, { soldOn: "2026-12-20", quantity: 7 }];
    const days = regularDemandDaysByMonth(sales, new Set(), "2026-12-24", stockoutDays).flat();

    expect(days).toHaveLength(expectedDayCount);
    expect(days.includes("2026-12-20")).toBe(expectedHasStockoutDay);
  });
});
