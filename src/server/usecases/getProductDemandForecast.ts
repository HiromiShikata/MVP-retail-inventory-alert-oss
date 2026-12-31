import type { ProductDemandForecastView } from "../../domain/entities";
import { forecastDailyDemand, monthlyDailyRates, regularDemandDaysByMonth, regularDemandForecast, salesWithinWindow } from "../domain/demandPlanning";
import { saleWeekState, trendCorrection, weekStartOf } from "../domain/salesTrend";
import type { Product, Sale } from "../domain/types";
import { NotFoundError } from "../domain/errors";
import type { Deps, GoogleTrendRow } from "./ports";
import { googleTrendsSearchTermOf } from "../domain/googleTrendsTerm";

const productWeekStates = (sales: readonly Sale[], product: Product, asOfDate: string) => {
  const grouped = new Map<string, { quantity: number; amount: number | null }>();
  for (const sale of salesWithinWindow(sales, asOfDate)) {
    const weekStart = weekStartOf(sale.soldOn);
    const current = grouped.get(weekStart) ?? { quantity: 0, amount: 0 };
    grouped.set(weekStart, { quantity: current.quantity + sale.quantity, amount: current.amount === null || sale.amount == null ? null : current.amount + sale.amount });
  }
  return [...grouped].map(([weekStart, week]) => ({
    weekStart,
    state: saleWeekState(week, product.price),
  }));
};

const trendView = (product: Product, rows: GoogleTrendRow[], asOfDate: string, usedDaysByMonth: readonly (readonly string[])[]): ProductDemandForecastView["trend"] => {
  const term = product.netTrendTerm;
  if (term == null) return { state: "noTerm" };
  if (rows.length === 0) return { state: "notFetched", term };
  const eligibleRows = rows.filter((row) => row.weekStart.slice(0, 10) <= asOfDate.slice(0, 10)).sort((left, right) => left.weekStart.localeCompare(right.weekStart));
  const correction = trendCorrection(eligibleRows, asOfDate, usedDaysByMonth);
  if (correction.state === "noData") return { state: "noData", term };
  const newest = eligibleRows.at(-1);
  return {
    state: "ok",
    term,
    fetchedAt: newest?.fetchedAt ?? rows.at(-1)!.fetchedAt,
    weeks: eligibleRows.map(({ weekStart, value }) => ({ weekStart, value })),
  };
};

export const getProductDemandForecast = async (deps: Pick<Deps, "products" | "sales" | "googleTrends" | "stockHistory">, productId: string, asOfDate = new Date().toISOString().slice(0, 10)): Promise<ProductDemandForecastView> => {
  const product = await deps.products.get(productId);
  if (!product) throw new NotFoundError();
  const [sales, categoryTerms, stockouts] = await Promise.all([
    deps.sales.list(undefined, productId),
    deps.googleTrends.listCategoryTerms(),
    deps.stockHistory.listStockoutDays(),
  ]);
  const term = googleTrendsSearchTermOf({ netTrendTerm: product.netTrendTerm, category: product.department }, categoryTerms);
  const trendRows = term === null ? [] : await deps.googleTrends.listByTerm(term);
  const windowedSales = salesWithinWindow(sales, asOfDate);
  const stores = new Set(windowedSales.map((sale) => sale.storeId));
  const stockoutStoresByDay = new Map<string, Set<string>>();
  for (const row of stockouts) {
    if (row.productId !== productId || !stores.has(row.storeId)) continue;
    const dates = stockoutStoresByDay.get(row.date) ?? new Set<string>();
    dates.add(row.storeId);
    stockoutStoresByDay.set(row.date, dates);
  }
  const excludedDays = [...stockoutStoresByDay].filter(([, ids]) => ids.size === stores.size).map(([date]) => date);
  const annualDaily = forecastDailyDemand(monthlyDailyRates(windowedSales, asOfDate, excludedDays)).dailyDemand;
  const weekStates = productWeekStates(windowedSales, product, asOfDate);
  const saleWeeks = new Set(weekStates.filter((week) => week.state === "sale").map((week) => week.weekStart));
  const regularDaily = regularDemandForecast(windowedSales, saleWeeks, asOfDate, excludedDays)?.dailyDemand ?? null;
  const usedDaysByMonth = regularDemandDaysByMonth(windowedSales, saleWeeks, asOfDate, excludedDays);
  const saleWeeksUnpriced = weekStates.some((week) => week.state === "unpriced");
  const trend = trendView({ ...product, netTrendTerm: term }, trendRows, asOfDate, usedDaysByMonth);
  const corrected = trendCorrection(trendRows, asOfDate, usedDaysByMonth);
  const correction = corrected.state === "ok" ? { state: "ok" as const, factor: corrected.factor } : { state: "noData" as const };
  const factor = correction.state === "ok" ? correction.factor : 1;
  const correctedBase = regularDaily;
  return {
    trend,
    forecast: {
      annualDaily,
      regularDaily,
      saleWeeksUnpriced,
      correction,
      correctedDaily: correctedBase === null ? null : correctedBase * factor,
    },
  };
};
