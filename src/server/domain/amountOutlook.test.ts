import { describe, expect, it } from "vitest";
import {
  addMonths,
  endOfPeriod,
  forecastPeriodsAfter,
  isMonthEnd,
  latestAsOf,
  lastPeriodAsOf,
  measureForSource,
  outlookFor,
  outlookPointsFor,
  type PeriodValue,
} from "./amountOutlook";

const flat = (period: string, months: number, value: number): PeriodValue[] =>
  Array.from({ length: months }, (_, index) => ({
    period: addMonths(period, index),
    value,
  }));

describe("period arithmetic", () => {
  it.each([
    { period: "2025-06", months: 1, expected: "2025-07" },
    { period: "2025-12", months: 1, expected: "2026-01" },
    { period: "2026-01", months: -1, expected: "2025-12" },
    { period: "2026-10", months: 3, expected: "2027-01" },
  ])(
    "addMonths($period, $months) is $expected",
    ({ period, months, expected }) => {
      expect(addMonths(period, months)).toBe(expected);
    },
  );

  it.each([
    { asOf: "2025-06-30", expected: true },
    { asOf: "2024-02-29", expected: true },
    { asOf: "2025-02-28", expected: true },
    { asOf: "2025-06-15", expected: false },
    { asOf: "2025-06-29", expected: false },
  ])("isMonthEnd($asOf) is $expected", ({ asOf, expected }) => {
    expect(isMonthEnd(asOf)).toBe(expected);
  });

  it.each([
    { asOf: "2025-06-30", expected: "2025-06" },
    { asOf: "2025-06-15", expected: "2025-05" },
    { asOf: "2026-01-31", expected: "2026-01" },
  ])("lastPeriodAsOf($asOf) is $expected", ({ asOf, expected }) => {
    expect(lastPeriodAsOf(asOf)).toBe(expected);
  });

  it("returns the three months after the last included period", () => {
    expect(forecastPeriodsAfter("2025-06")).toEqual([
      "2025-07",
      "2025-08",
      "2025-09",
    ]);
  });

  it.each([
    { period: "2025-06", expected: "2025-06-30" },
    { period: "2024-02", expected: "2024-02-29" },
  ])("endOfPeriod($period) is $expected", ({ period, expected }) => {
    expect(endOfPeriod(period)).toBe(expected);
  });

  it("uses the latest period's month end as the latest time point", () => {
    expect(
      latestAsOf([
        { period: "2026-10", value: 1 },
        { period: "2025-06", value: 2 },
      ]),
    ).toBe("2026-10-31");
    expect(latestAsOf([])).toBe("");
  });
});

describe("outlookFor", () => {
  it("keeps the three-month summary period while the detail series forecasts twelve months", () => {
    const rows = flat("2025-01", 6, 100);
    const outlook = outlookFor(rows, "2025-06-30");
    expect(outlook.lastPeriod).toBe("2025-06");
    expect(outlook.forecastPeriods).toEqual(["2025-07", "2025-08", "2025-09"]);
    expect(outlook.forecastPerMonth).toBeCloseTo(100);
    expect(outlook.forecastTotal).toBeCloseTo(300);
    expect(outlook.latestActual).toBe(100);
    expect(outlook.actualTotal).toBeNull();
    expect(outlook.differenceRate).toBeNull();
  });

  it.each([
    {
      name: "all three actual months exist after the time point",
      rows: [
        ...flat("2025-01", 6, 100),
        { period: "2025-07", value: 110 },
        { period: "2025-08", value: 120 },
        { period: "2025-09", value: 130 },
      ],
      expectedActualTotal: 360,
      expectedDifference: 20,
      expectedForecastTotal: 300,
    },
    {
      name: "only some months exist after the time point, so no actual total is shown",
      rows: [...flat("2025-01", 6, 100), { period: "2025-07", value: 110 }],
      expectedActualTotal: null,
      expectedDifference: null,
      expectedForecastTotal: 300,
    },
    {
      name: "no history means no forecast and no difference",
      rows: [{ period: "2025-07", value: 5 }],
      expectedActualTotal: null,
      expectedDifference: null,
      expectedForecastTotal: 0,
    },
  ])("$name", ({ rows, expectedActualTotal, expectedDifference, expectedForecastTotal }) => {
    const outlook = outlookFor(rows, "2025-06-30");
    expect(outlook.forecastPeriods).toEqual(["2025-07", "2025-08", "2025-09"]);
    expect(outlook.forecastTotal).toBe(expectedForecastTotal);
    expect(outlook.actualTotal).toBe(expectedActualTotal);
    if (expectedDifference === null) expect(outlook.differenceRate).toBeNull();
    else expect(outlook.differenceRate).toBeCloseTo(expectedDifference);
  });

  it("never reads rows after the time point for the forecast", () => {
    const withoutFuture = outlookFor(flat("2025-01", 6, 100), "2025-06-30");
    const withFuture = outlookFor(
      [...flat("2025-01", 6, 100), { period: "2025-07", value: 9999 }],
      "2025-06-30",
    );
    expect(withFuture.forecastPerMonth).toBeCloseTo(
      withoutFuture.forecastPerMonth,
    );
  });

  it("clamps a negative forecast to zero and returns no difference", () => {
    const outlook = outlookFor(
      [...flat("2025-01", 6, 0), { period: "2025-07", value: 5 }],
      "2025-06-30",
    );
    expect(outlook.forecastTotal).toBe(0);
    expect(outlook.differenceRate).toBeNull();
  });
});

describe("outlookPointsFor", () => {
  it("marks history as actual, the next twelve months as forecast and future actuals", () => {
    const rows = [
      ...flat("2025-04", 3, 100),
      { period: "2025-07", value: 110 },
    ];
    const points = outlookPointsFor(rows, "2025-06-30");
    expect(points.map((point) => point.period)).toEqual([
      "2025-04",
      "2025-05",
      "2025-06",
      "2025-07",
      "2025-08",
      "2025-09", "2025-10", "2025-11", "2025-12", "2026-01", "2026-02",
      "2026-03", "2026-04", "2026-05", "2026-06",
    ]);
    expect(points.find((point) => point.period === "2025-06")).toEqual({
      period: "2025-06",
      actual: 100,
      forecast: null,
      actualAfter: null,
    });
    expect(points.find((point) => point.period === "2025-07")).toEqual({
      period: "2025-07",
      actual: null,
      forecast: 100,
      actualAfter: 110,
    });
    expect(
      points.find((point) => point.period === "2025-08")?.actualAfter,
    ).toBeNull();
  });

  it.each([
    {
      name: "ends at the latest available month after the forecast window",
      rows: [...flat("2015-01", 142, 100)],
      expectedLastPeriod: "2026-10",
    },
    {
      name: "ends at the twelfth forecast month when data ends earlier",
      rows: [...flat("2015-01", 126, 100)],
      expectedLastPeriod: "2026-06",
    },
  ])("$name", ({ rows, expectedLastPeriod }) => {
    const points = outlookPointsFor(rows, "2025-06-30");
    expect(points.at(-1)?.period).toBe(expectedLastPeriod);
    expect(points.filter((point) => point.forecast !== null)).toHaveLength(12);
  });

  it("covers every actual month before and after the time point through the latest month", () => {
    const rows = flat("2015-01", 142, 100);
    const points = outlookPointsFor(rows, "2025-06-30");
    expect(points.filter((point) => point.actual !== null).map((point) => point.period)).toEqual(
      rows.slice(0, 126).map((row) => row.period),
    );
    expect(points.filter((point) => point.actualAfter !== null).map((point) => point.period)).toEqual(
      rows.slice(126).map((row) => row.period),
    );
    expect(points.filter((point) => point.forecast !== null).map((point) => point.period)).toEqual(
      rows.slice(126, 138).map((row) => row.period),
    );
    expect(points.filter((point) => point.forecast !== null && point.period <= "2025-06")).toHaveLength(0);
    expect(points.filter((point) => point.forecast !== null && point.period > "2026-06")).toHaveLength(0);
    expect(points.filter((point) => point.actual === null && point.period <= "2025-06")).toHaveLength(0);
    expect(points.filter((point) => point.actualAfter === null && point.period > "2025-06")).toHaveLength(0);
    expect(points.at(-1)?.period).toBe("2026-10");
  });
});

describe("measureForSource", () => {
  it.each([
    { source: "estat-household-survey", expected: "household_spending" },
    { source: "meti-commercial-dynamics", expected: "store_sales_amount" },
    { source: null, expected: "sales_quantity" },
  ])("maps $source to $expected", ({ source, expected }) => {
    expect(measureForSource(source)).toBe(expected);
  });
});
