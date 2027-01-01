export { RECENT_SALES_WINDOW_DAYS, recentSalesWindowBounds } from "./salesWindow";
import { recentSalesWindowBounds } from "./salesWindow";
import { addDays, utcMidnightMilliseconds } from "./isoDate";
const DAY_MILLISECONDS = 86400000;

type Sale = { soldOn: string; quantity: number; amount?: number | null };
type TrendWeek = { weekStart: string; value: number };
export type SaleWeek = { quantity: number; amount: number | null };
export type SaleWeekState = "regular" | "sale" | "unpriced";
export type TrendCorrection = { state: "ok"; factor: number; weeksUsed: number } | { state: "noData" };
type TrendCorrectionReady = {
  state: "ready";
  completedWeeks: readonly TrendWeek[];
  newestWeeks: readonly TrendWeek[];
  lastFetchedDay: string;
  trendByDay: ReadonlyMap<string, number>;
};
export type TrendCorrectionPreparation = TrendCorrectionReady | { state: "noData" };

const dateAtUtcMidnight = utcMidnightMilliseconds;
const sum = (sales: readonly Sale[]): number => sales.reduce((total, sale) => total + sale.quantity, 0);

export const recentSalesSum = (sales: readonly Sale[], asOfDate: string): number => {
  const { startDate, endDate } = recentSalesWindowBounds(asOfDate);
  return sum(sales.filter((sale) => sale.soldOn.slice(0, 10) >= startDate && sale.soldOn.slice(0, 10) <= endDate));
};

export const previousRecentSalesSum = (sales: readonly Sale[], asOfDate: string): number => {
  const { previousStartDate, previousEndDate } = recentSalesWindowBounds(asOfDate);
  const previousSales = sales.filter((sale) => sale.soldOn.slice(0, 10) >= previousStartDate && sale.soldOn.slice(0, 10) <= previousEndDate);
  return sum(previousSales);
};

type RecentSalesWeekBounds = { startDate: string; endDate: string };
let recentSalesWeekBoundsCache: { asOf: string; weeks: readonly RecentSalesWeekBounds[] } | null = null;

export const recentSalesWeeklySeries = (sales: readonly Sale[], asOfDate: string): number[] => {
  const asOf = asOfDate.slice(0, 10);
  if (recentSalesWeekBoundsCache?.asOf !== asOf) {
    recentSalesWeekBoundsCache = { asOf, weeks: Array.from({ length: 12 }, (_, index) => {
      const endDate = addDays(asOf, -1);
      const startDate = addDays(endDate, -104 + index * 7);
      return { startDate, endDate: addDays(startDate, 27) };
    }) };
  }
  const weeks = recentSalesWeekBoundsCache.weeks;
  const totals = Array.from({ length: 12 }, () => 0);
  for (const sale of sales) {
    const soldOn = sale.soldOn.slice(0, 10);
    for (let index = 0; index < weeks.length; index++) {
      if (soldOn >= weeks[index].startDate && soldOn <= weeks[index].endDate) totals[index] += sale.quantity;
    }
  }
  return totals;
};

export const prepareTrendCorrection = (weeks: readonly TrendWeek[], asOfDate: string): TrendCorrectionPreparation => {
  const asOf = asOfDate.slice(0, 10);
  const completedWeeks = weeks.filter((week) => addDays(week.weekStart, 6) <= asOf).sort((left, right) => left.weekStart.localeCompare(right.weekStart));
  if (completedWeeks.length < 4) return { state: "noData" };
  const newestWeeks = completedWeeks.slice(-4);
  if (newestWeeks.some((week, index) => index > 0 && dateAtUtcMidnight(week.weekStart) - dateAtUtcMidnight(newestWeeks[index - 1]!.weekStart) !== 7 * DAY_MILLISECONDS)) return { state: "noData" };
  const lastCompletedWeek = completedWeeks[completedWeeks.length - 1]!;
  if (addDays(lastCompletedWeek.weekStart, 6) < addDays(asOf, -14)) return { state: "noData" };
  const fetchedWeeks = weeks.filter((week) => week.weekStart.slice(0, 10) <= asOf);
  const lastFetchedDay = addDays(fetchedWeeks.reduce((latest, week) => (week.weekStart > latest ? week.weekStart : latest), ""), 6);
  const trendByDay = new Map<string, number>();
  for (const week of fetchedWeeks) {
    for (let offset = 0; offset < 7; offset += 1) trendByDay.set(addDays(week.weekStart, offset), week.value);
  }
  return { state: "ready", completedWeeks, newestWeeks, lastFetchedDay, trendByDay };
};

export const applyTrendCorrection = (preparation: TrendCorrectionPreparation, usedDaysByMonth: readonly (readonly string[])[]): TrendCorrection => {
  if (preparation.state === "noData") return preparation;
  const { completedWeeks, newestWeeks, lastFetchedDay, trendByDay } = preparation;
  const monthTrendValues: number[] = [];
  for (const usedDays of usedDaysByMonth) {
    const fetchedUsedDays = usedDays.filter((day) => day <= lastFetchedDay);
    if (fetchedUsedDays.length === 0) continue;
    let total = 0;
    for (const day of fetchedUsedDays) {
      const trend = trendByDay.get(day);
      if (trend === undefined) return { state: "noData" };
      total += trend;
    }
    monthTrendValues.push(total / fetchedUsedDays.length);
  }
  if (monthTrendValues.length === 0) return { state: "noData" };
  let denominator = monthTrendValues[0]!;
  for (const value of monthTrendValues) denominator = 0.2 * value + 0.8 * denominator;
  if (denominator === 0) return { state: "noData" };
  const numerator = newestWeeks.reduce((total, week) => total + week.value, 0) / 4;
  return { state: "ok", factor: Math.min(2, numerator / denominator), weeksUsed: completedWeeks.length };
};

export const trendCorrection = (weeks: readonly TrendWeek[], asOfDate: string, usedDaysByMonth: readonly (readonly string[])[]): TrendCorrection =>
  applyTrendCorrection(prepareTrendCorrection(weeks, asOfDate), usedDaysByMonth);

export const saleWeekState = (week: SaleWeek, listPrice: number): SaleWeekState => {
  if (week.amount == null) return "unpriced";
  if (week.quantity === 0) return "regular";
  return week.amount / week.quantity < listPrice ? "sale" : "regular";
};

export const weekStartOf = (isoDate: string): string => {
  const date = new Date(dateAtUtcMidnight(isoDate));
  const dayOfWeek = date.getUTCDay();
  return addDays(isoDate, dayOfWeek === 0 ? -6 : 1 - dayOfWeek);
};
