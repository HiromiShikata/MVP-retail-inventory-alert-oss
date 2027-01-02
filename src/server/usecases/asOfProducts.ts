import type { Product, Sale, Stock } from "../domain/types";
import { forecastAtAsOf } from "../domain/asOfForecast";
import { productMetrics } from "../domain/productMetrics";
import { googleTrendsSearchTermOf, type GoogleTrendCategoryTerm } from "../domain/googleTrendsTerm";
import { saleWeekState, trendCorrection, weekStartOf } from "../domain/salesTrend";
import { regularDemandDaysByMonth, salesWithinWindow } from "../domain/demandPlanning";
import type { GoogleTrendRow } from "./ports";
import type { StockoutDay } from "../domain/stockHistory";
import { allStoreStockoutDays } from "./allStoreStockoutDays";

const groupByProductId = <T extends { productId: string }>(rows: readonly T[]): Map<string, T[]> => {
  const grouped = new Map<string, T[]>();
  for (const row of rows) {
    const group = grouped.get(row.productId);
    if (group) group.push(row);
    else grouped.set(row.productId, [row]);
  }
  return grouped;
};

export const productsAsOf = (
  products: readonly Product[],
  stocks: readonly Stock[],
  sales: readonly Sale[],
  asOf: string,
  allSales: readonly Sale[],
  latestIngestedSoldOn: string,
  googleTrendRows: readonly GoogleTrendRow[] = [],
  categoryTerms: readonly GoogleTrendCategoryTerm[] = [],
  demandForecastEnabled: boolean,
  stockoutDays: readonly StockoutDay[] = [],
) => {
  const allStoreStockoutDaysByProduct = demandForecastEnabled ? allStoreStockoutDays(salesWithinWindow(sales, asOf), stockoutDays) : new Map();
  const stocksByProduct = groupByProductId(stocks);
  const salesByProduct = groupByProductId(sales);
  const allSalesByProduct = groupByProductId(allSales);
  return products.map((product) => {
    const productStocks = stocksByProduct.get(product.id) ?? [];
    const productSales = salesByProduct.get(product.id) ?? [];
    const productAllSales = allSalesByProduct.get(product.id) ?? [];
    const metrics = productMetrics(
      product,
      productStocks,
      productSales,
      productSales,
      asOf,
      asOf.slice(0, 7),
      asOf,
      demandForecastEnabled,
    );
    const searchTerm = googleTrendsSearchTermOf(
      { netTrendTerm: product.netTrendTerm, category: product.department },
      categoryTerms,
    );
    const weekStates = new Map<string, { quantity: number; amount: number | null }>();
    const windowedSales = salesWithinWindow(productSales, asOf);
    for (const sale of windowedSales) {
      const weekStart = weekStartOf(sale.soldOn);
      const week = weekStates.get(weekStart) ?? { quantity: 0, amount: 0 };
      week.quantity += sale.quantity;
      week.amount = week.amount === null || sale.amount == null ? null : week.amount + sale.amount;
      weekStates.set(weekStart, week);
    }
    const saleWeeks = new Set([...weekStates].filter(([, week]) => saleWeekState(week, product.price) === "sale").map(([weekStart]) => weekStart));
    const excludedDays = allStoreStockoutDaysByProduct.get(product.id) ?? [];
    const usedDaysByMonth = regularDemandDaysByMonth(windowedSales, saleWeeks, asOf, excludedDays);
    const correction = demandForecastEnabled ? trendCorrection(
      googleTrendRows.filter((row) => row.searchTerm === searchTerm),
      asOf,
      usedDaysByMonth,
    ) : { state: "noData" as const };
    return {
      ...product,
      stock: productStocks.reduce((sum, stock) => sum + stock.onHand, 0),
      ...metrics,
      ...(productSales.length ? {} : { monthlySales: [0] }),
      asOf,
      ...forecastAtAsOf({
        asOf,
        salesUpToAsOf: productSales,
        allSales: productAllSales,
        latestIngestedSoldOn,
        trendFactor: demandForecastEnabled && correction.state === "ok" ? correction.factor : 1,
        demandForecastEnabled,
      }),
    };
  });
};
