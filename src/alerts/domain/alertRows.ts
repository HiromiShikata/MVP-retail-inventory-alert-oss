import type { InventoryAlert } from "../../domain/entities";
import type { Product, Store } from "../../domain/entities";
import { alertKindLabels } from "./metrics";
import { averageDailySalesOverTwelveMonths, stockDays } from "../../domain/inventory";
import type { SortDirection } from "../../domain/route";
const severity: Record<InventoryAlert["kind"], number> = { "shortage-risk": 5, "reorder-point-breach": 4, "return-deadline": 3, "price-drift": 2, stagnation: 1 };
export const alertRows = (alerts: InventoryAlert[]): InventoryAlert[] => {
  const rows = new Map<string, InventoryAlert>();
  alerts.forEach((alert) => {
    const key = `${alert.productId}:${alert.storeId}`;
    const current = rows.get(key);
    if (!current || severity[alert.kind] > severity[current.kind]) rows.set(key, alert);
  });
  return [...rows.values()];
};
export type AlertSortKey = "product" | "kind" | "store" | "stock" | "days" | "status";
export const sortedAlertRows = (alerts: InventoryAlert[], products: Product[], stores: Store[], sortKey: AlertSortKey, sortDirection: SortDirection): InventoryAlert[] => [...alertRows(alerts)].sort((left, right) => {
  const leftProduct = products.find((product) => product.id === left.productId);
  const rightProduct = products.find((product) => product.id === right.productId);
  const leftStore = stores.find((store) => store.id === left.storeId);
  const rightStore = stores.find((store) => store.id === right.storeId);
  const value = (alert: InventoryAlert, product: Product | undefined, store: Store | undefined) => sortKey === "product" ? product?.name ?? "" : sortKey === "kind" ? alertKindLabels[alert.kind] : sortKey === "store" ? store?.name ?? "" : sortKey === "stock" ? product?.stock ?? -1 : sortKey === "days" ? stockDays(product?.stock ?? 0, averageDailySalesOverTwelveMonths(product?.monthlySales)) ?? -1 : alert.status;
  const leftValue = value(left, leftProduct, leftStore);
  const rightValue = value(right, rightProduct, rightStore);
  return (leftValue < rightValue ? -1 : leftValue > rightValue ? 1 : 0) * (sortDirection === "asc" ? 1 : -1);
});
