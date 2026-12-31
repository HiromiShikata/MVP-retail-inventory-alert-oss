import { effectiveStockOf } from "./inventoryAmounts";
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

export const monthlyDailyRates = (sales: readonly { soldOn: string; quantity: number }[], asOfDate: string, stockoutDates: readonly string[] = []): number[] => {
  if (sales.length === 0) return [];
  const totals = new Map<string, number>();
  const stockoutsByMonth = new Map<string, number>();
  for (const date of stockoutDates) {
    if (date <= asOfDate) stockoutsByMonth.set(date.slice(0, 7), (stockoutsByMonth.get(date.slice(0, 7)) ?? 0) + 1);
  }
  for (const sale of sales) totals.set(sale.soldOn.slice(0, 7), (totals.get(sale.soldOn.slice(0, 7)) ?? 0) + sale.quantity);
  const months = [...totals.keys()].sort();
  const [firstYear, firstMonth] = months[0].split("-").map(Number);
  const [lastYear, lastMonth] = asOfDate.slice(0, 7).split("-").map(Number);
  const asOfDay = Number(asOfDate.slice(8, 10));
  const rates: number[] = [];
  let year = firstYear;
  let month = firstMonth;
  while (year < lastYear || (year === lastYear && month <= lastMonth)) {
    const key = `${year}-${String(month).padStart(2, "0")}`;
    const elapsedDays = year === lastYear && month === lastMonth ? asOfDay : daysInMonth(year, month);
    const stockoutDays = stockoutsByMonth.get(key) ?? 0;
    const inStockDays = elapsedDays - stockoutDays;
    if (inStockDays > 0) {
      const observedDemand = totals.get(key) ?? 0;
      const dailyDemand = observedDemand / inStockDays;
      rates.push(dailyDemand);
    }
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return rates;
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
