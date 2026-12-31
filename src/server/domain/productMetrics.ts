import type { Product, Sale, Stock } from "./types";

export type StoreStock = {
  storeId: string;
  onHand: number;
  targetStock: number;
};
export type ProductMetrics = {
  monthlySales: number[];
  salesMonths: string[];
  averageDailySales: number;
  sellThroughRate: number | null;
  stockByStore: StoreStock[];
  weeklySales?: number[];
  weeklySalesStartDates?: string[];
};

const monthOf = (date: string) => date.slice(0, 7);
const shiftMonth = (month: string, offset: number) => {
  const [year, value] = month.split("-").map(Number);
  const date = new Date(Date.UTC(year, value - 1 + offset, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
};

const salesByProductCache = new WeakMap<
  readonly Sale[],
  Map<string, Sale[]>
>();
const salesByProduct = (sales: readonly Sale[]) => {
  const cached = salesByProductCache.get(sales);
  if (cached) return cached;
  const grouped = new Map<string, Sale[]>();
  for (const sale of sales) {
    const rows = grouped.get(sale.productId);
    if (rows) rows.push(sale);
    else grouped.set(sale.productId, [sale]);
  }
  salesByProductCache.set(sales, grouped);
  return grouped;
};

export const productMetrics = (
  product: Product,
  stocks: readonly Stock[],
  sales: readonly Sale[],
  weeklySalesSource: readonly Sale[] = [],
  weeklySalesAsOfDate?: string,
  monthAnchor?: string,
): ProductMetrics => {
  const productStocks = stocks.filter(
    (stock) => stock.productId === product.id,
  );
  const productSales = salesByProduct(sales).get(product.id) ?? [];
  const latestMonth =
    [
      ...productSales.map((sale) => monthOf(sale.soldOn)),
      ...productStocks.map((stock) => monthOf(stock.asOf)),
    ]
      .sort()
      .at(-1) ?? monthOf(new Date().toISOString());
  const asOf = monthAnchor ?? latestMonth;
  const months = Array.from({ length: 12 }, (_, index) =>
    shiftMonth(asOf, index - 11),
  );
  const monthlyTotals = new Map<string, number>();
  for (const sale of productSales) {
    const month = monthOf(sale.soldOn);
    monthlyTotals.set(month, (monthlyTotals.get(month) ?? 0) + sale.quantity);
  }
  const monthlySales = months.map((month) => monthlyTotals.get(month) ?? 0);
  const sold = monthlySales.reduce((sum, value) => sum + value, 0);
  const stock = productStocks.reduce((sum, value) => sum + value.onHand, 0);
  const productWeeklySales =
    salesByProduct(weeklySalesSource).get(product.id) ?? [];
  const weeklySales = productWeeklySales.length
    ? (() => {
        const asOfTimestamp = Date.parse(
          `${weeklySalesAsOfDate ?? productStocks.at(-1)?.asOf ?? new Date().toISOString().slice(0, 10)}T00:00:00Z`,
        );
        const totals = Array.from({ length: 12 }, () => 0);
        const weeklySalesStartDates = Array.from(
          { length: 12 },
          (_, index) => {
            const start = new Date(asOfTimestamp);
            start.setUTCDate(
              start.getUTCDate() - (index === 11 ? 7 : (12 - index) * 7),
            );
            return start.toISOString().slice(0, 10);
          },
        );
        for (const sale of productWeeklySales) {
          const soldOn = Date.parse(`${sale.soldOn}T00:00:00Z`);
          const daysBeforeAsOf = (asOfTimestamp - soldOn) / 86400000;
          if (daysBeforeAsOf < 0 || daysBeforeAsOf > 84) continue;
          const bucketIndex = 12 - Math.ceil(daysBeforeAsOf / 7);
          const clampedIndex = Math.max(0, Math.min(11, bucketIndex));
          totals[clampedIndex] += sale.quantity;
        }
        return { totals, weeklySalesStartDates };
      })()
    : undefined;
  return {
    monthlySales,
    salesMonths: months,
    averageDailySales: sold / 365,
    sellThroughRate: sold + stock === 0 ? null : sold / (sold + stock),
    stockByStore: productStocks.map((value) => ({
      storeId: value.storeId,
      onHand: value.onHand,
      targetStock: product.targetStock,
    })),
    ...(weeklySales
      ? {
          weeklySales: weeklySales.totals,
          weeklySalesStartDates: weeklySales.weeklySalesStartDates,
        }
      : {}),
  };
};

export const allProductsRates = (
  products: readonly Product[],
  stocks: readonly Stock[],
  sales: readonly Sale[],
) => {
  const metrics = products.map((product) =>
    productMetrics(product, stocks, sales),
  );
  const sold = metrics.reduce(
    (sum, value) => sum + value.monthlySales.reduce((a, b) => a + b, 0),
    0,
  );
  const stock = metrics.reduce(
    (sum, value) => sum + value.stockByStore.reduce((a, b) => a + b.onHand, 0),
    0,
  );
  const sellThroughRate = sold + stock === 0 ? null : sold / (sold + stock);
  const crossValues = products
    .map((product, index) => {
      const productSold = metrics[index].monthlySales.reduce(
        (a, b) => a + b,
        0,
      );
      const productStock = metrics[index].stockByStore.reduce(
        (a, b) => a + b.onHand,
        0,
      );
      return productStock === 0
        ? null
        : ((product.price - 0) / product.price) * (productSold / productStock);
    })
    .filter(
      (value): value is number => value !== null && Number.isFinite(value),
    );
  return {
    sellThroughRate,
    crossRatio: crossValues.length
      ? crossValues.reduce((a, b) => a + b, 0) / crossValues.length
      : null,
  };
};
