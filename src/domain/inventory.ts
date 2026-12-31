import type { Product, Store, StoreInventory } from "./entities";

export const stockDays = (onHand: number, dailySales: number): number | null =>
  dailySales > 0 ? onHand / dailySales : null;

const DAYS_IN_SAMPLE_PERIOD = 365;

export const averageDailySalesOverTwelveMonths = (monthlySales: readonly number[] | undefined): number =>
  (monthlySales ?? []).reduce((total, sales) => total + sales, 0) / DAYS_IN_SAMPLE_PERIOD;

export const requiredOrderQuantity = (
  targetStock: number,
  onHand: number,
  inTransit: number,
  onOrder: number,
): number => Math.max(0, targetStock - (onHand + inTransit + onOrder));

export type StoreInventoryRow = StoreInventory & { store: Store; stockDays: number | null };
export const safetyStock = (monthlySales: readonly number[] | undefined, leadTimeDays: number): number => averageDailySalesOverTwelveMonths(monthlySales) * leadTimeDays;
export const deriveStoreInventoryRows = (product: Product, stores: readonly Store[]): StoreInventoryRow[] => (product.storeInventory ?? []).flatMap((data) => {
  const store = stores.find((candidate) => candidate.id === data.storeId && candidate.departments.includes(product.department));
  return store ? [{ ...data, store, stockDays: stockDays(data.stock, data.dailySales) }] : [];
});
export type TransferProposal = { fromStore: string; toStore: string; quantity: number };
export const deriveTransferProposal = (rows: readonly StoreInventoryRow[]): TransferProposal | null => {
  const source = rows.find((row) => row.stock > row.targetStock);
  const destination = rows.find((row) => row.stock < row.targetStock);
  return source && destination ? { fromStore: source.store.name, toStore: destination.store.name, quantity: Math.min(source.stock - source.targetStock, destination.targetStock - destination.stock) } : null;
};

export const sellThroughRate = (monthlySales: readonly number[], stock: number): number | null => {
  const sold = monthlySales.reduce((total, value) => total + value, 0);
  const denominator = sold + stock;
  return denominator === 0 ? null : sold / denominator;
};

export const grossMarginRate = (price: number, cost: number): number | null => price === 0 ? null : (price - cost) / price;

export const inventoryTurnoverRate = (annualSales: number, stock: number): number | null => stock === 0 ? null : annualSales / stock;

export const crossRatio = (price: number, cost: number, annualSales: number, stock: number): number | null => {
  const margin = grossMarginRate(price, cost);
  const turnover = inventoryTurnoverRate(annualSales, stock);
  return margin === null || turnover === null ? null : margin * turnover;
};
