import type { InventoryAlert, Product } from "../../domain/entities";
import { crossRatio, sellThroughRate as calculateSellThroughRate } from "../../domain/inventory";
export { markAlertsDone, markAlertsInProgress } from "./alertActions";

export const selectedAlertIds = (filters: Record<string, string>): string[] => filters.ids?.split(",").filter(Boolean) ?? [];
export const toggleSelectedAlert = (ids: readonly string[], id: string): string[] => ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id];
export const filterSelectedAlerts = (alerts: InventoryAlert[], ids: readonly string[]): InventoryAlert[] => alerts.filter((alert) => ids.includes(alert.id));
export const soldUnits = (products: readonly Product[]): number => products.reduce((total, product) => total + (product.monthlySales ?? []).reduce((sum, value) => sum + value, 0), 0);
export const remainingStock = (products: readonly Product[]): number => products.reduce((total, product) => total + product.stock, 0);
export const sellThroughRate = (products: readonly Product[]): number | null => {
  const sales = products.flatMap((product) => product.monthlySales ?? []);
  return calculateSellThroughRate(sales, remainingStock(products));
};
export const crossRate = (products: readonly Product[]): number | null => {
  if (!products.length) return null;
  const values = products.map((product) => product.unitCost == null ? null : crossRatio(product.price, product.unitCost, (product.monthlySales ?? []).reduce((sum, value) => sum + value, 0), product.stock)).filter((value): value is number => value !== null);
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
};
export const percentage = (value: number | null): string => value === null ? "－" : `${Math.round(value * 100)}%`;
