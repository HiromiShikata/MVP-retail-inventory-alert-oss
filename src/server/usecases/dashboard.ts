import { buildDashboardSummary, type DashboardSummary } from "../domain/dashboard";
import { recomputeAlerts, listAlerts } from "./alerts";
import { rebuildPurchaseCostsFromImports } from "./purchaseCosts";
import type { Deps } from "./ports";
import { selectPurchaseNowAlerts } from "../../domain/purchaseNowAlerts";

export type DashboardAlertRow = Awaited<ReturnType<typeof listAlerts>>[number] & {
  productName: string;
  storeName: string;
};
export type Dashboard = {
  summary: DashboardSummary;
  toPurchase: DashboardAlertRow[];
  stagnant: DashboardAlertRow[];
};

export const dashboardForAccess = async (deps: Deps, now: Date, demandForecastEnabled = false): Promise<Dashboard> => {
  const [, read, products, stocks, stores] = await Promise.all([
    rebuildPurchaseCostsFromImports(deps, now.toISOString()),
    recomputeAlerts(deps, now, demandForecastEnabled),
    deps.products.list(),
    deps.stock.list(),
    deps.stores.list(),
  ]);
  const [alerts, costs] = await Promise.all([
    listAlerts(deps, undefined, read, demandForecastEnabled),
    deps.purchaseCosts.list(),
  ]);
  const unitCostByProduct = new Map(costs.map((cost) => [cost.productId, cost.unitCost]));
  const productNameById = new Map(products.map((product) => [product.id, product.name]));
  const storeNameById = new Map(stores.map((store) => [store.id, store.name]));
  const rows: DashboardAlertRow[] = alerts.map((alert) => ({
    ...alert,
    productName: productNameById.get(alert.productId) ?? "",
    storeName: storeNameById.get(alert.storeId) ?? "",
  }));
  const toPurchase = selectPurchaseNowAlerts(rows);
  const purchaseKinds = new Set(["shortage-risk", "reorder-point-breach"]);
  const summary = buildDashboardSummary({
    alerts: [
      ...rows.filter(
        (row) => row.status !== "未対応" || !purchaseKinds.has(row.kind),
      ),
      ...toPurchase,
    ],
    stocks: stocks.map((stock) => ({
      productId: stock.productId,
      onHand: stock.onHand,
      unitCost: unitCostByProduct.get(stock.productId) ?? null,
    })),
    products: products.map((product) => ({
      id: product.id,
      unitCost: unitCostByProduct.get(product.id) ?? null,
    })),
  });
  const stagnant = rows
    .filter((row) => row.status === "未対応" && row.kind === "stagnation")
    .sort((a, b) => (b.stockValueAmount ?? 0) - (a.stockValueAmount ?? 0));
  return { summary, toPurchase, stagnant };
};
