import type { StockoutDay } from "../domain/stockHistory";
import type { Sale } from "../domain/types";

export const allStoreStockoutDays = (
  sales: readonly Sale[],
  stockouts: readonly StockoutDay[],
): ReadonlyMap<string, readonly string[]> => {
  const storesByProduct = new Map<string, Set<string>>();
  for (const sale of sales) {
    const stores = storesByProduct.get(sale.productId) ?? new Set<string>();
    stores.add(sale.storeId);
    storesByProduct.set(sale.productId, stores);
  }
  const stockoutStoresByProductDay = new Map<string, Set<string>>();
  for (const row of stockouts) {
    if (!storesByProduct.get(row.productId)?.has(row.storeId)) continue;
    const key = `${row.productId}\u0000${row.date}`;
    const dayStores = stockoutStoresByProductDay.get(key) ?? new Set<string>();
    dayStores.add(row.storeId);
    stockoutStoresByProductDay.set(key, dayStores);
  }
  const datesByProduct = new Map<string, string[]>();
  for (const [key, stores] of stockoutStoresByProductDay) {
    const separator = key.indexOf("\u0000");
    const productId = key.slice(0, separator);
    const date = key.slice(separator + 1);
    if (stores.size !== storesByProduct.get(productId)?.size) continue;
    const dates = datesByProduct.get(productId) ?? [];
    dates.push(date);
    datesByProduct.set(productId, dates);
  }
  return datesByProduct;
};
