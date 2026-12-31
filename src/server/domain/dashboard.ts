import type { AlertKind, AlertStatus } from "./types";

export type DashboardAlert = {
  kind: AlertKind;
  status: AlertStatus;
  productId: string;
  storeId?: string;
  purchaseAmount: number | null;
  profitAmount: number | null;
  stockValueAmount: number | null;
};
export type DashboardStock = { productId: string; onHand: number; unitCost: number | null };
export type DashboardProduct = { id: string; unitCost: number | null };
export type DashboardSummary = {
  stock: { productCount: number; amount: number | null };
  toPurchase: { count: number; amount: number | null; withoutCostCount: number };
  stagnant: { count: number; amount: number | null };
  shortageRisk: { count: number; profitAmount: number | null };
  productsWithoutCostCount: number;
};

const sumKnown = (values: readonly (number | null)[]): number | null => {
  if (values.length === 0) return 0;
  const knownValues = values.filter((value): value is number => value !== null);
  return knownValues.length === 0 ? null : knownValues.reduce((sum, value) => sum + value, 0);
};

const purchaseKey = (alert: DashboardAlert, index: number): string =>
  alert.storeId === undefined ? `${index}\u0000${alert.productId}` : `${alert.storeId}\u0000${alert.productId}`;

const uniquePurchaseAlerts = (alerts: readonly DashboardAlert[]): DashboardAlert[] => {
  const selected = new Map<string, DashboardAlert>();
  for (const [index, alert] of alerts.entries()) {
    const key = purchaseKey(alert, index);
    const existing = selected.get(key);
    if (!existing || (existing.kind === "reorder-point-breach" && alert.kind === "shortage-risk"))
      selected.set(key, alert);
  }
  return [...selected.values()];
};

const isUnhandled = (alert: DashboardAlert, kind: AlertKind): boolean =>
  alert.kind === kind && alert.status === "未対応";

export const buildDashboardSummary = (input: {
  alerts: readonly DashboardAlert[];
  stocks: readonly DashboardStock[];
  products: readonly DashboardProduct[];
}): DashboardSummary => {
  const stocked = input.stocks.filter((stock) => stock.onHand > 0);
  const toPurchase = input.alerts.filter(
    (alert) =>
      alert.status === "未対応" &&
      (alert.kind === "shortage-risk" || alert.kind === "reorder-point-breach"),
  );
  const uniqueToPurchase = uniquePurchaseAlerts(toPurchase);
  const stagnant = input.alerts.filter((alert) => isUnhandled(alert, "stagnation"));
  const shortage = input.alerts.filter((alert) => isUnhandled(alert, "shortage-risk"));
  return {
    stock: {
      productCount: new Set(stocked.map((stock) => stock.productId)).size,
      amount: sumKnown(stocked.map((stock) => (stock.unitCost === null ? null : stock.onHand * stock.unitCost))),
    },
    toPurchase: {
      count: uniqueToPurchase.length,
      amount: sumKnown(uniqueToPurchase.map((alert) => alert.purchaseAmount)),
      withoutCostCount: uniqueToPurchase.filter((alert) => alert.purchaseAmount === null).length,
    },
    stagnant: {
      count: stagnant.length,
      amount: sumKnown(stagnant.map((alert) => alert.stockValueAmount)),
    },
    shortageRisk: {
      count: shortage.length,
      profitAmount: sumKnown(shortage.map((alert) => alert.profitAmount)),
    },
    productsWithoutCostCount: input.products.filter((product) => product.unitCost === null).length,
  };
};
