import { forecastDailyDemand } from "./demandPlanning";

export type OutlookMeasure =
  "household_spending" | "store_sales_amount" | "sales_quantity";
export type OutlookUnit = "yen" | "million_yen" | "piece";
export type PeriodValue = { period: string; value: number };

export type OutlookSeries = {
  measure: OutlookMeasure;
  unit: OutlookUnit;
  rows: PeriodValue[];
};

export type AmountOutlook = {
  method: "tsb" | "ses" | null;
  lastPeriod: string;
  forecastPeriods: string[];
  latestActual: number | null;
  forecastPerMonth: number;
  forecastTotal: number;
  actualTotal: number | null;
  differenceRate: number | null;
};

export type AmountOutlookPoint = {
  period: string;
  actual: number | null;
  forecast: number | null;
  actualAfter: number | null;
};

const monthCount = (period: string): number =>
  Number(period.slice(0, 4)) * 12 + Number(period.slice(5, 7)) - 1;

const periodFromCount = (count: number): string => {
  const year = Math.floor(count / 12);
  const month = (count % 12) + 1;
  return `${year}-${String(month).padStart(2, "0")}`;
};

export const addMonths = (period: string, months: number): string =>
  periodFromCount(monthCount(period) + months);

export const isMonthEnd = (asOf: string): boolean => {
  const year = Number(asOf.slice(0, 4));
  const month = Number(asOf.slice(5, 7));
  const day = Number(asOf.slice(8, 10));
  return day === new Date(Date.UTC(year, month, 0)).getUTCDate();
};

export const lastPeriodAsOf = (asOf: string): string =>
  isMonthEnd(asOf) ? asOf.slice(0, 7) : addMonths(asOf.slice(0, 7), -1);

export const forecastPeriodsAfter = (lastPeriod: string): string[] =>
  [1, 2, 3].map((months) => addMonths(lastPeriod, months));

export const endOfPeriod = (period: string): string => {
  const next = addMonths(period, 1);
  return new Date(Date.parse(`${next}-01T00:00:00Z`) - 86400000)
    .toISOString()
    .slice(0, 10);
};

export const latestAsOf = (rows: readonly PeriodValue[]): string => {
  const latest = rows.reduce(
    (max, row) => (row.period > max ? row.period : max),
    rows[0]?.period ?? "",
  );
  return latest === "" ? "" : endOfPeriod(latest);
};

const filledHistory = (
  rows: readonly PeriodValue[],
  lastPeriod: string,
): number[] => {
  const byPeriod = new Map(rows.map((row) => [row.period, row.value]));
  const first = rows.reduce(
    (min, row) => (row.period < min ? row.period : min),
    lastPeriod,
  );
  const values: number[] = [];
  for (let period = first; period <= lastPeriod; period = addMonths(period, 1))
    values.push(byPeriod.get(period) ?? 0);
  return values;
};

export const outlookFor = (
  rows: readonly PeriodValue[],
  asOf: string,
): AmountOutlook => {
  const lastPeriod = lastPeriodAsOf(asOf);
  const forecastPeriods = forecastPeriodsAfter(lastPeriod);
  const history = rows.filter((row) => row.period <= lastPeriod);
  const forecastPerMonth =
    history.length === 0
      ? 0
      : Math.max(
          0,
          forecastDailyDemand(filledHistory(history, lastPeriod)).dailyDemand,
        );
  const forecastTotal = forecastPerMonth * forecastPeriods.length;
  const byPeriod = new Map(rows.map((row) => [row.period, row.value]));
  const after = forecastPeriods.map((period) => byPeriod.get(period));
  const actualTotal = after.every((value) => value !== undefined)
    ? after.reduce<number>((sum, value) => sum + (value ?? 0), 0)
    : null;
  return {
    method: null,
    lastPeriod,
    forecastPeriods,
    latestActual: byPeriod.get(lastPeriod) ?? null,
    forecastPerMonth,
    forecastTotal,
    actualTotal,
    differenceRate:
      actualTotal !== null && forecastTotal > 0
        ? ((actualTotal - forecastTotal) / forecastTotal) * 100
        : null,
  };
};

export const forecastMethodFor = (
  rows: readonly PeriodValue[],
  asOf: string,
): "tsb" | "ses" | null => {
  const lastPeriod = lastPeriodAsOf(asOf);
  const history = rows.filter((row) => row.period <= lastPeriod);
  return history.length === 0
    ? null
    : forecastDailyDemand(filledHistory(history, lastPeriod)).method;
};

export const outlookPointsFor = (
  rows: readonly PeriodValue[],
  asOf: string,
  timePointEnabled = true,
): AmountOutlookPoint[] => {
  const lastPeriod = lastPeriodAsOf(asOf);
  const outlook = outlookFor(rows, asOf);
  const byPeriod = new Map(rows.map((row) => [row.period, row.value]));
  const first = rows.reduce(
    (min, row) => (row.period < min ? row.period : min),
    lastPeriod,
  );
  const detailForecastPeriods = Array.from({ length: timePointEnabled ? 12 : 3 }, (_, index) =>
    addMonths(lastPeriod, index + 1),
  );
  const latestDataPeriod = timePointEnabled
    ? rows.reduce(
        (max, row) => (row.period > max ? row.period : max),
        lastPeriod,
      )
    : detailForecastPeriods.at(-1)!;
  const last = latestDataPeriod > detailForecastPeriods.at(-1)!
    ? latestDataPeriod
    : detailForecastPeriods.at(-1)!;
  const points: AmountOutlookPoint[] = [];
  for (let period = first; period <= last; period = addMonths(period, 1)) {
    const isForecast = detailForecastPeriods.includes(period);
    points.push({
      period,
      actual: period <= lastPeriod ? (byPeriod.get(period) ?? 0) : null,
      forecast: isForecast ? outlook.forecastPerMonth : null,
      actualAfter: period > lastPeriod
        ? timePointEnabled
          ? (byPeriod.get(period) ?? null)
          : isForecast
            ? (byPeriod.get(period) ?? null)
            : null
        : null,
    });
  }
  return points;
};

export const measureForSource = (source: string | null): OutlookMeasure =>
  source === "estat-household-survey"
    ? "household_spending"
    : source === "meti-commercial-dynamics"
      ? "store_sales_amount"
      : "sales_quantity";
