import type { Product, Sale, Stock } from "../domain/types";
import { forecastAtAsOf } from "../domain/asOfForecast";
import { productMetrics } from "../domain/productMetrics";

export const productsAsOf = (
  products: readonly Product[],
  stocks: readonly Stock[],
  sales: readonly Sale[],
  asOf: string,
  allSales: readonly Sale[],
  latestIngestedSoldOn: string,
) => products.map((product) => {
  const productStocks = stocks.filter((stock) => stock.productId === product.id);
  const productSales = sales.filter((sale) => sale.productId === product.id);
  const productAllSales = allSales.filter((sale) => sale.productId === product.id);
  const metrics = productMetrics(
    product,
    productStocks,
    productSales,
    productSales,
    asOf,
    asOf.slice(0, 7),
  );
  return {
    ...product,
    stock: productStocks.reduce((sum, stock) => sum + stock.onHand, 0),
    ...metrics,
    ...(productSales.length ? {} : { monthlySales: [0] }),
    asOf,
    ...forecastAtAsOf({ asOf, salesUpToAsOf: productSales, allSales: productAllSales, latestIngestedSoldOn }),
  };
});
