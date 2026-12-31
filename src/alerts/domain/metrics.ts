import type { AlertKind } from "../../domain/alert";
import type { InventoryAlert, Product } from "../../domain/entities";
import { averageDailySalesOverTwelveMonths, crossRatio, sellThroughRate as calculateSellThroughRate, stockDays } from "../../domain/inventory";
import { departmentLabel } from "../../domain/entities";
export const alertKindLabels: Record<AlertKind, string> = { "shortage-risk": "欠品の恐れ", "reorder-point-breach": "発注点割れ", stagnation: "滞留", "return-deadline": "返品期限", "price-drift": "相場ずれ" };
export const countByKind = (alerts: InventoryAlert[]): Record<AlertKind, number> => {
  const result = { "shortage-risk": 0, "reorder-point-breach": 0, stagnation: 0, "return-deadline": 0, "price-drift": 0 };
  alerts.forEach((alert) => { result[alert.kind] += 1; });
  return result;
};
export const median = (values: readonly number[]): number => { if (!values.length) return 0; const sorted = [...values].sort((a, b) => a - b); const middle = Math.floor(sorted.length / 2); return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2; };
export const inventoryDaysByDepartment = (products: Product[]): Record<string, number> => {
  const grouped: Record<string, number[]> = {};
  products.forEach((product) => {
    const days = stockDays(product.stock, averageDailySalesOverTwelveMonths(product.monthlySales));
    if (days !== null) (grouped[product.department] ??= []).push(days);
  });
  return Object.fromEntries(Object.entries(grouped).map(([key, values]) => [key, median(values)]));
};
export const inventoryDaysSummary = (products: Product[]): number | null => {
  const byDepartment = inventoryDaysByDepartment(products);
  const entries = Object.entries(byDepartment);
  return entries.length ? median(entries.map(([, days]) => days)) : null;
};
export type DepartmentMetric = { department: string; value: number | null };
export const departmentMetricRows = (products: Product[], metric: "stock-days" | "sell-through" | "cross-ratio"): DepartmentMetric[] => {
  const grouped = new Map<string, Product[]>();
  products.forEach((product) => { const key = departmentLabel(product.department, product.condition); grouped.set(key, [...(grouped.get(key) ?? []), product]); });
  return [...grouped.entries()].map(([department, items]) => {
    const values = items.map((product) => { const annualSales = (product.monthlySales ?? []).reduce((sum, value) => sum + value, 0); if (metric === "stock-days") return stockDays(product.stock, averageDailySalesOverTwelveMonths(product.monthlySales)); if (metric === "sell-through") return calculateSellThroughRate(product.monthlySales ?? [], product.stock); return product.unitCost == null ? null : crossRatio(product.price, product.unitCost, annualSales, product.stock); }).filter((value): value is number => value !== null);
    return { department, value: values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null };
  });
};
export const filterAlerts = (alerts: InventoryAlert[], filters: Record<string, string>): InventoryAlert[] => alerts.filter((alert) => (!filters.kind || alert.kind === filters.kind) && (!filters.status || alert.status === filters.status));
