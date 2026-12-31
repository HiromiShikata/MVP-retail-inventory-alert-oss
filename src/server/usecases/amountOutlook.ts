import {
  latestAsOf,
  forecastMethodFor,
  measureForSource,
  outlookFor,
  outlookPointsFor,
  type AmountOutlook,
  type AmountOutlookPoint,
  type OutlookSeries,
  type OutlookUnit,
  type OutlookMeasure,
} from "../domain/amountOutlook";
import type { Deps } from "./ports";

type AmountOutlookDeps = Pick<Deps, "sales" | "salesAmounts">;

export type AmountOutlookRow = {
  productId: string;
  measure: OutlookMeasure;
  unit: OutlookUnit;
  outlook: AmountOutlook;
};

export type ProductAmountOutlook = {
  productId: string;
  measure: OutlookMeasure;
  unit: OutlookUnit;
  asOf: string;
  outlook: AmountOutlook;
  points: AmountOutlookPoint[];
};

const addValue = (
  series: Map<string, OutlookSeries>,
  productId: string,
  row: { period: string; value: number },
  measure: OutlookMeasure,
  unit: OutlookUnit,
) => {
  const current = series.get(productId) ?? { measure, unit, rows: [] };
  const existing = current.rows.find((item) => item.period === row.period);
  if (existing) existing.value += row.value;
  else current.rows.push({ period: row.period, value: row.value });
  series.set(productId, current);
};

export const amountSeriesByProduct = async (
  deps: AmountOutlookDeps,
  storeId?: string,
): Promise<Map<string, OutlookSeries>> => {
  const [amounts, monthly] = await Promise.all([
    deps.salesAmounts?.listMonthly(storeId) ?? Promise.resolve([]),
    deps.sales.listMonthlyTotals(storeId),
  ]);
  const series = new Map<string, OutlookSeries>();
  for (const row of amounts) {
    addValue(
      series,
      row.productId,
      { period: row.period, value: row.amount },
      measureForSource(row.source),
      row.unit,
    );
  }
  for (const row of monthly) {
    if (series.has(row.productId)) continue;
    addValue(
      series,
      row.productId,
      { period: row.soldOn.slice(0, 7), value: row.quantity },
      "sales_quantity",
      "piece",
    );
  }
  return series;
};

const latestOf = (series: Map<string, OutlookSeries>): string =>
  latestAsOf([...series.values()].flatMap((item) => item.rows));

export const amountOutlookRows = async (
  deps: AmountOutlookDeps,
  options: { asOf?: string; storeId?: string; timePointEnabled?: boolean },
): Promise<AmountOutlookRow[]> => {
  const series = await amountSeriesByProduct(deps, options.storeId);
  const asOf = options.asOf ?? latestOf(series);
  if (asOf === "") return [];
  return [...series.entries()].map(([productId, item]) => ({
    productId,
    measure: item.measure,
    unit: item.unit,
    outlook: {
      ...outlookFor(item.rows, asOf),
      method: forecastMethodFor(item.rows, asOf),
    },
  }));
};

export const productAmountOutlook = async (
  deps: AmountOutlookDeps,
  options: { productId: string; asOf?: string; storeId?: string; timePointEnabled?: boolean },
): Promise<ProductAmountOutlook | null> => {
  const series = await amountSeriesByProduct(deps, options.storeId);
  const item = series.get(options.productId);
  if (item === undefined) return null;
  const asOf = options.asOf ?? latestOf(series);
  if (asOf === "") return null;
  return {
    productId: options.productId,
    measure: item.measure,
    unit: item.unit,
    asOf,
    outlook: {
      ...outlookFor(item.rows, asOf),
      method: forecastMethodFor(item.rows, asOf),
    },
    points: outlookPointsFor(item.rows, asOf, options.timePointEnabled !== false),
  };
};
