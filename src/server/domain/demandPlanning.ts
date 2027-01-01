import { effectiveStockOf } from "./inventoryAmounts";
import type { Sale } from "./types";
import { recentSalesWindowBounds } from "./salesWindow";
import { addDays as addDaysToIsoDate } from "./isoDate";
export const demandPlanningDefaults = {
  serviceLevel: 0.95,
  reviewPeriodDays: 7,
  defaultLeadTimeDays: 7,
  stagnationDays: 60,
  sesSmoothing: 0.2,
  tsbDemandSmoothing: 0.1,
  tsbProbabilitySmoothing: 0.1,
  intermittentAdiCutoff: 1.32,
} as const;

const departmentLabelByCode: Record<string, string> = {
  book: "本・コミック",
  magazine: "本・コミック",
  stationery: "文具",
  goods: "雑貨",
  "trading-card": "トレカ",
  game: "ゲーム",
  hobby: "ホビー",
  cd: "CD・DVD",
};

export const departmentGroupLabel = (department: string): string => departmentLabelByCode[department] ?? department;

const minimumStagnationSampleCount = 4;

const quantileOfSorted = (sorted: readonly number[], fraction: number): number => {
  const position = (sorted.length - 1) * fraction;
  const lower = Math.floor(position);
  const upper = Math.ceil(position);
  return sorted[lower] + (sorted[upper] - sorted[lower]) * (position - lower);
};

export const stagnationFence = (coverDays: readonly number[]): number | null => {
  if (coverDays.length < minimumStagnationSampleCount) return null;
  const sorted = [...coverDays].sort((left, right) => left - right);
  const firstQuartile = quantileOfSorted(sorted, 0.25);
  const thirdQuartile = quantileOfSorted(sorted, 0.75);
  return thirdQuartile + 1.5 * (thirdQuartile - firstQuartile);
};

export type ForecastPass = { predictions: number[]; next: number; probability: number; previousProbability: number };

const mean = (values: readonly number[]): number => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0);

const median = (values: readonly number[]): number | null => {
  if (values.length === 0) return null;
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

const daysInMonth = (year: number, month: number): number => new Date(Date.UTC(year, month, 0)).getUTCDate();

export const daysInMonthOf = (isoDate: string): number => {
  const date = new Date(`${isoDate.slice(0, 10)}T00:00:00Z`);
  return daysInMonth(date.getUTCFullYear(), date.getUTCMonth() + 1);
};

export const normalQuantile = (probability: number): number => {
  const a = [-3.969683028665376e1, 2.209460984245205e2, -2.759285104469687e2, 1.38357751867269e2, -3.066479806614716e1, 2.506628277459239];
  const b = [-5.447609879822406e1, 1.615858368580409e2, -1.556989798598866e2, 6.680131188771972e1, -1.328068155288572e1];
  const c = [-7.784894002430293e-3, -3.223964580411365e-1, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [7.784695709041462e-3, 3.224671290700398e-1, 2.445134137142996, 3.754408661907416];
  const low = 0.02425;
  if (probability < low) {
    const q = Math.sqrt(-2 * Math.log(probability));
    return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  if (probability > 1 - low) {
    const q = Math.sqrt(-2 * Math.log(1 - probability));
    return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1);
  }
  const q = probability - 0.5;
  const r = q * q;
  return ((((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q) / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
};

export const rootMeanSquareError = (errors: readonly number[]): number => Math.sqrt(mean(errors.map((error) => error * error)));

export const sesForecast = (series: readonly number[], alpha: number): ForecastPass => {
  let level = series.length ? series[0] : 0;
  const predictions = series.map((value) => {
    const prediction = level;
    level = alpha * value + (1 - alpha) * level;
    return prediction;
  });
  return { predictions, next: level, probability: 1, previousProbability: 1 };
};

export const tsbForecast = (series: readonly number[], demandSmoothing: number, probabilitySmoothing: number): ForecastPass => {
  const nonZero = series.filter((value) => value > 0);
  let size = mean(nonZero);
  let probability = series.length ? nonZero.length / series.length : 0;
  let previousProbability = probability;
  const predictions = series.map((value) => {
    const prediction = probability * size;
    previousProbability = probability;
    const occurred = value > 0 ? 1 : 0;
    if (occurred) size = size + demandSmoothing * (value - size);
    probability = probability + probabilitySmoothing * (occurred - probability);
    return prediction;
  });
  return { predictions, next: probability * size, probability, previousProbability };
};

export const averageDemandInterval = (series: readonly number[]): number => {
  const occurrences = series.filter((value) => value > 0).length;
  return occurrences === 0 ? Infinity : series.length / occurrences;
};

export type ForecastResult = {
  method: "tsb" | "ses";
  dailyDemand: number;
  rmse: number;
  demandProbability: number;
  previousDemandProbability: number;
  historicalProbability: number;
};

export const forecastDailyDemand = (series: readonly number[]): ForecastResult => {
  const intermittent = averageDemandInterval(series) >= demandPlanningDefaults.intermittentAdiCutoff;
  const pass = intermittent
    ? tsbForecast(series, demandPlanningDefaults.tsbDemandSmoothing, demandPlanningDefaults.tsbProbabilitySmoothing)
    : sesForecast(series, demandPlanningDefaults.sesSmoothing);
  const errors = series.slice(1).map((value, index) => value - pass.predictions[index + 1]);
  const probabilityPass = tsbForecast(series, demandPlanningDefaults.tsbDemandSmoothing, demandPlanningDefaults.tsbProbabilitySmoothing);
  return {
    method: intermittent ? "tsb" : "ses",
    dailyDemand: pass.next,
    rmse: rootMeanSquareError(errors),
    demandProbability: probabilityPass.probability,
    previousDemandProbability: probabilityPass.previousProbability,
    historicalProbability: series.length ? series.filter((value) => value > 0).length / series.length : 0,
  };
};

export const dailyDemandStandardDeviation = (monthlyRateRmse: number, daysInMonth: number): number => monthlyRateRmse * Math.sqrt(daysInMonth);

export const safetyStockFor = (input: { zValue: number; dailyDemandStandardDeviation: number; dailyDemand: number; reviewPeriodDays: number; leadTimeDays: number; leadTimeStandardDeviationDays: number }): number =>
  input.zValue * Math.sqrt((input.reviewPeriodDays + input.leadTimeDays) * input.dailyDemandStandardDeviation ** 2 + input.dailyDemand ** 2 * input.leadTimeStandardDeviationDays ** 2);

export const reorderPointFor = (dailyDemand: number, reviewPeriodDays: number, leadTimeDays: number, safetyStock: number): number =>
  dailyDemand * (reviewPeriodDays + leadTimeDays) + safetyStock;

export const targetStockFor = (reorderPoint: number, dailyDemand: number, reviewPeriodDays: number): number => reorderPoint + dailyDemand * reviewPeriodDays;

export type LeadTimeObservation = { productId: string; supplier: string; department: string; days: number };
export type LeadTimeSubject = { productId: string; department: string; suppliers: readonly string[] };

const leadTimeObservationCache = new WeakMap<readonly LeadTimeObservation[], Map<string, LeadTimeObservation[]>>();

const leadTimeObservationsFor = (observations: readonly LeadTimeObservation[], subject: LeadTimeSubject): LeadTimeObservation[] => {
  const key = `${subject.productId}\u0000${subject.department}\u0000${subject.suppliers.join("\u0000")}`;
  const cached = leadTimeObservationCache.get(observations)?.get(key);
  if (cached) return cached;
  const valid = observations.filter((observation) => observation.days > 0);
  const productObservations = valid.filter((observation) => observation.productId === subject.productId);
  const selected = productObservations.length > 0
    ? productObservations
    : valid.filter((observation) => subject.suppliers.includes(observation.supplier));
  const result = selected.length > 0
    ? selected
    : valid.filter((observation) => observation.department === subject.department);
  const bySubject = leadTimeObservationCache.get(observations) ?? new Map<string, LeadTimeObservation[]>();
  bySubject.set(key, result);
  leadTimeObservationCache.set(observations, bySubject);
  return result;
};

export const leadTimeDaysFor = (observations: readonly LeadTimeObservation[], subject: LeadTimeSubject, fallbackDays: number): number =>
  median(leadTimeObservationsFor(observations, subject).map((observation) => observation.days)) ?? fallbackDays;
export const hasLeadTimeObservations = (observations: readonly LeadTimeObservation[], subject: LeadTimeSubject): boolean => leadTimeObservationsFor(observations, subject).length > 0;

export const leadTimeStandardDeviationDaysFor = (observations: readonly LeadTimeObservation[], subject: LeadTimeSubject): number => {
  const selectedDays = leadTimeObservationsFor(observations, subject).map((observation) => observation.days);
  if (selectedDays.length < 2) return 0;
  const average = mean(selectedDays);
  return Math.sqrt(selectedDays.reduce((sum, days) => sum + (days - average) ** 2, 0) / (selectedDays.length - 1));
};

export const SALES_WINDOW_DAYS = 365;

const DAY_MILLISECONDS = 86400000;

export const salesWindowStartDate = (asOfDate: string): string => addDaysToIsoDate(asOfDate, -(SALES_WINDOW_DAYS - 1));

export const salesWithinWindow = <T extends { soldOn: string }>(sales: readonly T[], asOfDate: string): T[] => {
  const windowStart = salesWindowStartDate(asOfDate);
  const asOf = asOfDate.slice(0, 10);
  return sales.filter((sale) => sale.soldOn.slice(0, 10) >= windowStart && sale.soldOn.slice(0, 10) <= asOf);
};

export type DemandRow = {
  storeId: string;
  productId: string;
  weekStart: string;
  month: string;
  firstSoldOn: string;
  quantity: number;
  amount: number | null;
  recent4: number;
  previous4: number;
  nextMonthFirstSoldOn: string | null;
  nextMonthQuantity: number;
};

export type DemandWeeklyRow = {
  productId: string;
  year?: string;
  weeksJson: string;
};

type DemandWeekSummary = [number, number, number, number | null];
type DemandWeekEntry = [number, (number | null)[], ((number | null)[] | DemandWeekSummary)?, DemandWeekSummary?];
type DemandCompactWeekEntry = [number, number, number?, number?, (number | null)?];
type DemandWeeklyStore = [string, (DemandWeekEntry | DemandCompactWeekEntry)[], ...(DemandWeekEntry | null)[]];

const weekStartOf = (isoDate: string): string => {
  const date = new Date(`${isoDate.slice(0, 10)}T00:00:00Z`);
  const dayOfWeek = date.getUTCDay();
  date.setUTCDate(date.getUTCDate() + (dayOfWeek === 0 ? -6 : 1 - dayOfWeek));
  return date.toISOString().slice(0, 10);
};

export const demandRowsOf = (
  sales: readonly Sale[],
  asOfDate: string,
  excludeAsOfDay = false,
): DemandRow[] => {
  const asOf = asOfDate.slice(0, 10);
  const start = salesWindowStartDate(asOf);
  const { startDate: recentStart, endDate: recentEnd, previousStartDate: previousStart, previousEndDate: previousEnd } = excludeAsOfDay
    ? recentSalesWindowBounds(asOf)
    : { startDate: addDaysToIsoDate(asOf, -27), endDate: asOf, previousStartDate: addDaysToIsoDate(asOf, -55), previousEndDate: addDaysToIsoDate(asOf, -28) };
  const dateParts = new Map<string, { weekStart: string; month: string }>();
  const datePartsOf = (soldOn: string) => {
    const cached = dateParts.get(soldOn);
    if (cached) return cached;
    const value = { weekStart: weekStartOf(soldOn), month: soldOn.slice(0, 7) };
    dateParts.set(soldOn, value);
    return value;
  };
  const rows = new Map<string, DemandRow>();
  const monthTotals = new Map<string, Map<string, { firstSoldOn: string; quantity: number }>>();
  for (const sale of sales) {
    const soldOn = sale.soldOn.slice(0, 10);
    if (soldOn < start || soldOn > asOf) continue;
    const { weekStart, month } = datePartsOf(soldOn);
    const key = `${sale.storeId}\u0000${sale.productId}\u0000${weekStart}`;
    const recent4 = soldOn >= recentStart && soldOn <= recentEnd ? sale.quantity : 0;
    const previous4 = soldOn >= previousStart && soldOn <= previousEnd ? sale.quantity : 0;
    const current = rows.get(key);
    const totalsByMonth = monthTotals.get(key) ?? new Map<string, { firstSoldOn: string; quantity: number }>();
    const monthTotal = totalsByMonth.get(month);
    if (monthTotal) {
      monthTotal.firstSoldOn = soldOn < monthTotal.firstSoldOn ? soldOn : monthTotal.firstSoldOn;
      monthTotal.quantity += sale.quantity;
    } else {
      totalsByMonth.set(month, { firstSoldOn: soldOn, quantity: sale.quantity });
    }
    monthTotals.set(key, totalsByMonth);
    if (current) {
      current.quantity += sale.quantity;
      current.amount = current.amount === null || sale.amount == null ? null : current.amount + sale.amount;
      current.firstSoldOn = soldOn < current.firstSoldOn ? soldOn : current.firstSoldOn;
      current.recent4 += recent4;
      current.previous4 += previous4;
    } else {
      rows.set(key, {
        storeId: sale.storeId,
        productId: sale.productId,
        weekStart,
        month,
        firstSoldOn: soldOn,
        quantity: sale.quantity,
        amount: sale.amount ?? null,
        recent4,
        previous4,
        nextMonthFirstSoldOn: null,
        nextMonthQuantity: 0,
      });
    }
  }
  for (const row of rows.values()) {
    row.month = row.firstSoldOn.slice(0, 7);
    row.nextMonthFirstSoldOn = null;
    row.nextMonthQuantity = 0;
    for (const [month, total] of monthTotals.get(`${row.storeId}\u0000${row.productId}\u0000${row.weekStart}`) ?? []) {
      if (month <= row.month) continue;
      row.nextMonthQuantity += total.quantity;
      const firstSoldOn: string | null = row.nextMonthFirstSoldOn;
      row.nextMonthFirstSoldOn = total.firstSoldOn < (firstSoldOn ?? "9999-12-31") ? total.firstSoldOn : firstSoldOn;
    }
  }
  return [...rows.values()].sort((left, right) =>
    left.productId.localeCompare(right.productId) ||
    left.storeId.localeCompare(right.storeId) ||
    left.weekStart.localeCompare(right.weekStart),
  );
};

export const demandRowsOfWeeklySales = (
  weeklyRows: readonly DemandWeeklyRow[],
  asOfDate: string,
): DemandRow[] => {
  const asOf = asOfDate.slice(0, 10);
  const start = salesWindowStartDate(asOf);
  const { startDate: recentStart, endDate: recentEnd, previousStartDate: previousStart, previousEndDate: previousEnd } = recentSalesWindowBounds(asOf);
  const rows = new Map<string, DemandRow>();
  const monthTotals = new Map<string, Map<string, { firstSoldOn: string; quantity: number }>>();
  const datesByWeekStart = new Map<string, { dates: string[]; months: string[]; eligible: boolean[]; recent: boolean[]; previous: boolean[]; full: boolean; recentAll: boolean; previousAll: boolean; previousNone: boolean }>();
  const addWeek = (productId: string, storeId: string, weekStart: string, quantities: (number | null)[], amounts?: (number | null)[], summary: DemandWeekSummary | null = null) => {
    let dateParts = datesByWeekStart.get(weekStart);
    if (!dateParts) {
      const weekDate = new Date(`${weekStart}T00:00:00Z`);
      const dates: string[] = [];
      for (let dayIndex = 0; dayIndex < 7; dayIndex += 1) {
        dates.push(weekDate.toISOString().slice(0, 10));
        weekDate.setUTCDate(weekDate.getUTCDate() + 1);
      }
      dateParts = {
        dates,
        months: dates.map((date) => date.slice(0, 7)),
        eligible: dates.map((date) => date >= start && date <= asOf),
        recent: dates.map((date) => date >= recentStart && date <= recentEnd),
        previous: dates.map((date) => date >= previousStart && date <= previousEnd),
        full: dates[0] >= start && dates[6] <= asOf,
        recentAll: dates[0] >= recentStart && dates[6] <= recentEnd,
        previousAll: dates[0] >= previousStart && dates[6] <= previousEnd,
        previousNone: dates[6] < previousStart || dates[0] > previousEnd,
      };
      datesByWeekStart.set(weekStart, dateParts);
    }
    if (summary && dateParts.full && (dateParts.recentAll || !dateParts.recent[6]) && (dateParts.previousAll || dateParts.previousNone)) {
      const [quantity, firstDayIndex, nextMonthQuantity, nextMonthDayIndex] = summary;
      let amount: number | null = amounts ? 0 : null;
      if (amounts) for (let dayIndex = 0; dayIndex < 7; dayIndex += 1) {
        if (quantities[dayIndex] === null) continue;
        const dayAmount = amounts[dayIndex];
        if (dayAmount === null || dayAmount === undefined) { amount = null; break; }
        amount = (amount ?? 0) + dayAmount;
      }
      const firstSoldOn = dateParts.dates[firstDayIndex]!;
      const firstMonth = dateParts.months[firstDayIndex]!;
      const nextMonthFirstSoldOn = nextMonthDayIndex === null ? null : dateParts.dates[nextMonthDayIndex]!;
      const hasNextMonth = nextMonthFirstSoldOn !== null && nextMonthFirstSoldOn.slice(0, 7) > firstMonth;
      const nextQuantity = hasNextMonth ? nextMonthQuantity : 0;
      const key = `${storeId}\u0000${productId}\u0000${weekStart}`;
      const current = rows.get(key);
      if (current) {
        current.quantity += quantity;
        current.amount = current.amount === null || amount === null ? null : current.amount + amount;
        current.firstSoldOn = firstSoldOn < current.firstSoldOn ? firstSoldOn : current.firstSoldOn;
        current.recent4 += dateParts.recentAll ? quantity : 0;
        current.previous4 += dateParts.previousAll ? quantity : 0;
        current.month = current.firstSoldOn.slice(0, 7);
        current.nextMonthQuantity = firstMonth > current.month ? quantity : nextQuantity;
        current.nextMonthFirstSoldOn = firstMonth > current.month ? firstSoldOn : hasNextMonth ? nextMonthFirstSoldOn : null;
      } else {
        rows.set(key, { storeId, productId, weekStart, month: firstMonth, firstSoldOn, quantity, amount, recent4: dateParts.recentAll ? quantity : 0, previous4: dateParts.previousAll ? quantity : 0, nextMonthFirstSoldOn: hasNextMonth ? nextMonthFirstSoldOn : null, nextMonthQuantity: nextQuantity });
      }
      return;
    }
    let firstSoldOn = "9999-12-31";
    let quantity = 0;
    let amount: number | null = 0;
    let recent4 = 0;
    let previous4 = 0;
    let hasSale = false;
    const totalsByMonth = new Map<string, { firstSoldOn: string; quantity: number }>();
    for (let dayIndex = 0; dayIndex < 7; dayIndex += 1) {
      const dayQuantity = quantities[dayIndex];
      if (dayQuantity === null || dayQuantity === undefined || !dateParts.eligible[dayIndex]) continue;
      const soldOn = dateParts.dates[dayIndex]!;
      const month = dateParts.months[dayIndex]!;
      hasSale = true;
      quantity += dayQuantity;
      const dayAmount = amounts?.[dayIndex];
      amount = amount === null || dayAmount === null || dayAmount === undefined ? null : amount + dayAmount;
      firstSoldOn = soldOn < firstSoldOn ? soldOn : firstSoldOn;
      recent4 += dateParts.recent[dayIndex] ? dayQuantity : 0;
      previous4 += dateParts.previous[dayIndex] ? dayQuantity : 0;
      const monthTotal = totalsByMonth.get(month);
      if (monthTotal) {
        monthTotal.firstSoldOn = soldOn < monthTotal.firstSoldOn ? soldOn : monthTotal.firstSoldOn;
        monthTotal.quantity += dayQuantity;
      } else {
        totalsByMonth.set(month, { firstSoldOn: soldOn, quantity: dayQuantity });
      }
    }
    if (!hasSale) return;
    const month = firstSoldOn.slice(0, 7);
    const key = `${storeId}\u0000${productId}\u0000${weekStart}`;
    const current = rows.get(key);
    if (current) {
      current.quantity += quantity;
      current.amount = current.amount === null || amount === null ? null : current.amount + amount;
      current.firstSoldOn = firstSoldOn < current.firstSoldOn ? firstSoldOn : current.firstSoldOn;
      current.recent4 += recent4;
      current.previous4 += previous4;
    } else {
      rows.set(key, { storeId, productId, weekStart, month, firstSoldOn, quantity, amount, recent4, previous4, nextMonthFirstSoldOn: null, nextMonthQuantity: 0 });
    }
    monthTotals.set(key, totalsByMonth);
  };
  const weekStartsByYear = new Map<string, Map<number, string>>();
  for (const row of weeklyRows) {
    const encodedWeeks = JSON.parse(row.weeksJson) as unknown[];
    const firstWeek = encodedWeeks[0] as unknown[] | null;
    if (typeof firstWeek?.[1] === "string") {
      for (const [storeId, weekStart, quantities, amounts] of encodedWeeks as [string, string, (number | null)[], (number | null)[]][]) {
        addWeek(row.productId, storeId, weekStart, quantities, amounts);
      }
      continue;
    }
    if (!row.year) continue;
    const yearStart = `${row.year}-01-01`;
    const yearMonday = weekStartOf(yearStart);
    const yearWeeks = weekStartsByYear.get(row.year) ?? new Map<number, string>();
    weekStartsByYear.set(row.year, yearWeeks);
    for (const [storeId, weeks, ...boundaryWeeks] of encodedWeeks as DemandWeeklyStore[]) {
      const boundaryByOffset = new Map(boundaryWeeks.filter((week): week is DemandWeekEntry => week !== null).map((week) => [week[0], week]));
      for (const storedEntry of weeks) {
        const entry = boundaryByOffset.get(storedEntry[0]) ?? storedEntry;
        const weekOffset = entry[0];
        let weekStart = yearWeeks.get(weekOffset);
        if (!weekStart) {
          weekStart = addDaysToIsoDate(yearMonday, weekOffset * 7);
          yearWeeks.set(weekOffset, weekStart);
        }
        if (typeof entry[1] === "number") {
          const compact = entry as DemandCompactWeekEntry;
          addWeek(row.productId, storeId, weekStart, [], undefined, [compact[1], compact[2] ?? 0, compact[3] ?? 0, compact[4] ?? null]);
          continue;
        }
        const [, quantities, amountsOrSummary, finalSummary] = entry as DemandWeekEntry;
        const amounts = Array.isArray(amountsOrSummary) && amountsOrSummary.length === 7 ? amountsOrSummary : undefined;
        const summary = finalSummary ?? (amounts ? null : amountsOrSummary as DemandWeekSummary | null);
        addWeek(row.productId, storeId, weekStart, quantities, amounts, summary);
      }
    }
  }
  for (const [key, totals] of monthTotals) {
    const row = rows.get(key)!;
    row.month = row.firstSoldOn.slice(0, 7);
    row.nextMonthQuantity = 0;
    row.nextMonthFirstSoldOn = null;
    for (const [month, total] of totals) {
      if (month <= row.month) continue;
      row.nextMonthQuantity += total.quantity;
      row.nextMonthFirstSoldOn = total.firstSoldOn < (row.nextMonthFirstSoldOn ?? "9999-12-31") ? total.firstSoldOn : row.nextMonthFirstSoldOn;
    }
  }
  return [...rows.values()].sort((left, right) => left.productId.localeCompare(right.productId) || left.storeId.localeCompare(right.storeId) || left.weekStart.localeCompare(right.weekStart));
};

export const soldUnitsStockDays = (onHand: number, soldUnitsInWindow: number): number | null =>
  onHand > 0 && soldUnitsInWindow > 0 ? Math.round(onHand / (soldUnitsInWindow / SALES_WINDOW_DAYS)) : null;

type MonthPeriod = { month: string; elapsed: number };
let lastMonthPeriods: { startDate: string; asOfDate: string; periods: readonly MonthPeriod[] } | null = null;

const monthPeriodsFor = (startDate: string, asOfDate: string): readonly MonthPeriod[] => {
  if (lastMonthPeriods?.startDate === startDate && lastMonthPeriods.asOfDate === asOfDate) return lastMonthPeriods.periods;
  const [firstYear, firstMonth] = startDate.slice(0, 7).split("-").map(Number);
  const [lastYear, lastMonth] = asOfDate.slice(0, 7).split("-").map(Number);
  const periods: MonthPeriod[] = [];
  let year = firstYear;
  let month = firstMonth;
  while (year < lastYear || (year === lastYear && month <= lastMonth)) {
    const key = `${year}-${String(month).padStart(2, "0")}`;
    const monthEnd = `${key}-${String(daysInMonth(year, month)).padStart(2, "0")}`;
    const start = key === startDate.slice(0, 7) ? startDate : `${key}-01`;
    const end = asOfDate.slice(0, 7) === key ? asOfDate : monthEnd;
    const elapsed = (Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / DAY_MILLISECONDS + 1;
    periods.push({ month: key, elapsed });
    month += 1;
    if (month > 12) { month = 1; year += 1; }
  }
  lastMonthPeriods = { startDate, asOfDate, periods };
  return periods;
};

const monthlyRatesForPeriod = (
  sales: readonly { soldOn: string; quantity: number }[],
  asOfDate: string,
  startDate: string,
  excludedDays: ReadonlySet<string>,
): number[] => {
  const totals = new Map<string, number>();
  const exclusionsByMonth = new Map<string, number>();
  for (const sale of sales) {
    const month = sale.soldOn.slice(0, 7);
    totals.set(month, (totals.get(month) ?? 0) + sale.quantity);
  }
  for (const date of excludedDays) {
    if (date >= startDate && date <= asOfDate) {
      const month = date.slice(0, 7);
      exclusionsByMonth.set(month, (exclusionsByMonth.get(month) ?? 0) + 1);
    }
  }
  const rates: number[] = [];
  for (const { month, elapsed } of monthPeriodsFor(startDate, asOfDate)) {
    const available = elapsed - (exclusionsByMonth.get(month) ?? 0);
    if (available > 0) rates.push((totals.get(month) ?? 0) / available);
  }
  return rates;
};

export const monthlyDailyRates = (sales: readonly { soldOn: string; quantity: number }[], asOfDate: string, excludedDays: ReadonlySet<string> | readonly string[] = new Set(), periodStart?: string): number[] => {
  const windowed = salesWithinWindow(sales, asOfDate);
  if (windowed.length === 0) return [];
  const first = windowed.reduce((date, sale) => sale.soldOn < date ? sale.soldOn : date, "9999-12-31");
  const firstMonth = `${first.slice(0, 7)}-01`;
  const windowStart = salesWindowStartDate(asOfDate);
  const start = periodStart ?? (firstMonth > windowStart ? firstMonth : windowStart);
  return monthlyRatesForPeriod(windowed, asOfDate.slice(0, 10), start, new Set(excludedDays));
};

type RegularDemandWindow = { start: string; end: string; excluded: Set<string>; saleDays: Set<string> };

const regularDemandForecastFromWindow = (
  sales: readonly { soldOn: string; quantity: number }[],
  saleWeeks: ReadonlySet<string>,
  window: RegularDemandWindow,
): ForecastResult | null => {
  const { start, end, excluded, saleDays } = window;
  if (saleDays.size === SALES_WINDOW_DAYS) return null;
  const windowed = salesWithinWindow(sales, end);
  if (windowed.length === 0) return forecastDailyDemand([]);
  const first = windowed.reduce((date, sale) => sale.soldOn < date ? sale.soldOn : date, end);
  const firstMonth = `${first.slice(0, 7)}-01`;
  const periodStart = firstMonth > start ? firstMonth : start;
  const regular = saleWeeks.size === 0 ? windowed : windowed.filter((sale) => !saleWeeks.has(weekStartOf(sale.soldOn)));
  const rates = monthlyRatesForPeriod(regular.length ? regular : [{ soldOn: first, quantity: 0 }], end, periodStart, excluded);
  return forecastDailyDemand(rates);
};

const regularDemandWindow = (
  sales: readonly { soldOn: string; quantity: number }[],
  saleWeeks: ReadonlySet<string>,
  asOfDate: string,
  stockoutDays: readonly string[],
): RegularDemandWindow => {
  const start = salesWindowStartDate(asOfDate);
  const end = asOfDate.slice(0, 10);
  const excluded = new Set(stockoutDays);
  const saleDays = new Set<string>();
  for (const week of saleWeeks) {
    for (let offset = 0; offset < 7; offset += 1) {
      const date = addDaysToIsoDate(week, offset);
      if (date >= start && date <= end) { excluded.add(date); saleDays.add(date); }
    }
  }
  return { start, end, excluded, saleDays };
};

const regularDemandDaysByMonthFromWindow = (
  sales: readonly { soldOn: string; quantity: number }[],
  window: RegularDemandWindow,
): string[][] => {
  const { start, end, excluded } = window;
  const windowed = salesWithinWindow(sales, end);
  if (windowed.length === 0) return [];
  const first = windowed.reduce((date, sale) => sale.soldOn < date ? sale.soldOn : date, end);
  const firstMonth = `${first.slice(0, 7)}-01`;
  const periodStart = firstMonth > start ? firstMonth : start;
  const months = monthPeriodsFor(periodStart, end);
  return months.flatMap(({ month, elapsed }) => {
    const firstDay = month === periodStart.slice(0, 7) ? periodStart : `${month}-01`;
    const availableDays: string[] = [];
    for (let dayIndex = 0; dayIndex < elapsed; dayIndex += 1) {
      const day = addDaysToIsoDate(firstDay, dayIndex);
      if (!excluded.has(day)) availableDays.push(day);
    }
    return availableDays.length > 0 ? [availableDays] : [];
  });
};

export const regularDemandForecast = (
  sales: readonly { soldOn: string; quantity: number }[],
  saleWeeks: ReadonlySet<string>,
  asOfDate: string,
  stockoutDays: readonly string[] = [],
): ForecastResult | null => regularDemandForecastFromWindow(
  sales,
  saleWeeks,
  regularDemandWindow(sales, saleWeeks, asOfDate, stockoutDays),
);

export const regularDemandDaysByMonth = (
  sales: readonly { soldOn: string; quantity: number }[],
  saleWeeks: ReadonlySet<string>,
  asOfDate: string,
  stockoutDays: readonly string[] = [],
): string[][] => regularDemandDaysByMonthFromWindow(
  sales,
  regularDemandWindow(sales, saleWeeks, asOfDate, stockoutDays),
);

export const regularDemandSummary = (
  sales: readonly { soldOn: string; quantity: number }[],
  saleWeeks: ReadonlySet<string>,
  asOfDate: string,
  stockoutDays: readonly string[] = [],
): { forecast: ForecastResult | null; usedDaysByMonth: string[][] } => {
  const window = regularDemandWindow(sales, saleWeeks, asOfDate, stockoutDays);
  return {
    forecast: regularDemandForecastFromWindow(sales, saleWeeks, window),
    usedDaysByMonth: regularDemandDaysByMonthFromWindow(sales, window),
  };
};

export const originMonthlyDailyRates = (sales: readonly { soldOn: string; quantity: number }[], asOfDate: string, excludedDays: ReadonlySet<string> | readonly string[] = []): number[] => {
  if (sales.length === 0) return [];
  const firstMonth = sales.reduce((date, sale) => sale.soldOn < date ? sale.soldOn : date, "9999-12-31").slice(0, 7);
  return monthlyRatesForPeriod(sales, asOfDate.slice(0, 10), `${firstMonth}-01`, new Set(excludedDays));
};

const zeroDemandStagnantMinimumUnits = 10;

export const stagnationDecision = (input: { onHand: number; dailyDemand: number; thresholdDays: number }): boolean => {
  if (input.onHand <= 0) return false;
  if (input.dailyDemand <= 0) return input.onHand >= zeroDemandStagnantMinimumUnits;
  return input.onHand / input.dailyDemand > input.thresholdDays;
};

export const reorderAlertKinds = (input: { onHand: number; inTransit: number; onOrder: number; dailyDemand: number; leadTimeDays: number; reorderPoint: number }): ("shortage-risk" | "reorder-point-breach")[] => {
  const kinds: ("shortage-risk" | "reorder-point-breach")[] = [];
  if (input.dailyDemand > 0 && effectiveStockOf(input.onHand, input.onOrder) / input.dailyDemand < input.leadTimeDays) kinds.push("shortage-risk");
  if (input.onHand + input.inTransit + input.onOrder < input.reorderPoint) kinds.push("reorder-point-breach");
  return kinds;
};

const RECENT_SALES_DAYS = 56;

export const recentSalesStartDate = (asOfDate: string): string => addDaysToIsoDate(asOfDate, -(RECENT_SALES_DAYS - 1));

export const dailySalesMonths = (asOfDates: readonly string[], today: string): string[] => [
  ...new Set([
    ...[today, ...asOfDates].flatMap((date) => [salesWindowStartDate(date).slice(0, 7), date.slice(0, 7)]),
    recentSalesStartDate(today).slice(0, 7),
    addDaysToIsoDate(recentSalesStartDate(today), 28).slice(0, 7),
  ]),
];

export const demandSalesFromTotals = <Total extends { soldOn: string }, Daily extends { soldOn: string }>(
  monthlyTotals: readonly Total[],
  dailySales: readonly Daily[],
  asOfDates: readonly string[],
  today: string,
): { windowSales: (Total | Daily)[]; recentSales: Daily[] } => {
  const dailyMonths = new Set(dailySalesMonths(asOfDates, today));
  const recentStart = recentSalesStartDate(today);
  return {
    windowSales: [
      ...dailySales.filter((sale) => dailyMonths.has(sale.soldOn.slice(0, 7))),
      ...monthlyTotals.filter((total) => !dailyMonths.has(total.soldOn.slice(0, 7))),
    ],
    recentSales: dailySales.filter((sale) => sale.soldOn >= recentStart && sale.soldOn <= today),
  };
};
