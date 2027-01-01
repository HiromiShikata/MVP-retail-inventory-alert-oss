import type { AccessContext } from "./accessContext";
import { nodeForStoreProduct } from "../domain/placement";
import { stockAsOf } from "../domain/stockMovements";
import type { OrgUnit } from "../domain/orgTree";
import type { Deps } from "./ports";
import { recomputeAlerts } from "./alerts";

export type OverviewNode = {
  id: string;
  name: string;
  kind: string;
  parentId: string | null;
  unhandledAlertCount: number;
  lowStockCount: number;
};
export type Overview = { qualifies: boolean; nodes: OverviewNode[] };

export const overviewForAccessAt = async (
  deps: Deps,
  access: AccessContext,
  units: readonly OrgUnit[],
  asOf: string,
  demandForecastEnabled: boolean,
): Promise<Overview> => {
  const [movements, sales] = await Promise.all([
    deps.stockMovements!.list(undefined, undefined, asOf),
    deps.sales.list(),
  ]);
  const stocks = stockAsOf(movements, asOf);
  const datedSales = sales.filter((sale) => sale.soldOn <= asOf);
  const monthlySales = (storeId?: string, productId?: string) => {
    const totals = new Map<string, { storeId: string; productId: string; soldOn: string; quantity: number }>();
    for (const sale of datedSales.filter((row) => (!storeId || row.storeId === storeId) && (!productId || row.productId === productId))) {
      const soldOn = `${sale.soldOn.slice(0, 7)}-01`;
      const key = `${sale.storeId}\u0000${sale.productId}\u0000${soldOn}`;
      const current = totals.get(key);
      if (current) current.quantity += sale.quantity;
      else totals.set(key, { storeId: sale.storeId, productId: sale.productId, soldOn, quantity: sale.quantity });
    }
    return [...totals.values()];
  };
  const datedDeps = {
    ...deps,
    stock: { ...deps.stock, list: async () => stocks },
    sales: { ...deps.sales, list: async () => datedSales, listMonthlyTotals: async () => monthlySales() },
    alerts: {
      ...deps.alerts,
      list: async (storeId?: string) => (await deps.alerts.list(storeId)).map((alert) => ({ ...alert, status: "未対応" as const })),
      save: async () => {},
      delete: async () => {},
    },
  } as Deps;
  const computed = await recomputeAlerts(datedDeps, new Date(`${asOf}T00:00:00Z`), demandForecastEnabled);
  const reorderPointPairs = new Set(
    computed.alerts
      .filter((alert) => alert.kind === "reorder-point-breach")
      .map((alert) => `${alert.storeId}\u0000${alert.productId}`),
  );
  const overviewAlerts = computed.alerts.filter(
    (alert) =>
      alert.kind !== "shortage-risk" ||
      !reorderPointPairs.has(`${alert.storeId}\u0000${alert.productId}`),
  );
  return overviewForAccess(
    { ...datedDeps, alerts: { ...datedDeps.alerts, list: async () => overviewAlerts } },
    access,
    units,
  );
};

export const overviewForAccess = async (
  deps: Deps,
  access: AccessContext,
  units: readonly OrgUnit[],
): Promise<Overview> => {

  const placement = access.placement ?? {
    storeNodeIds: new Map(),
    departmentNodeIds: new Map(),
  };
  const dataNodeIds = new Set<string>(placement.storeNodeIds.values());
  for (const departments of placement.departmentNodeIds.values()) {
    for (const nodeId of departments.values()) dataNodeIds.add(nodeId);
  }

  const unitsById = new Map(units.map((unit) => [unit.id, unit]));
  const returnedNodeIds = new Set<string>();
  for (const dataNodeId of dataNodeIds) {
    let node = unitsById.get(dataNodeId);
    while (
      node !== undefined &&
      node.tenantId === access.tenantId &&
      access.visibleNodeIds.has(node.id)
    ) {
      returnedNodeIds.add(node.id);
      node = node.parentId === null ? undefined : unitsById.get(node.parentId);
    }
  }
  const returnedUnits = [...returnedNodeIds]
    .map((nodeId) => unitsById.get(nodeId))
    .filter(
      (unit): unit is OrgUnit =>
        unit !== undefined && unit.tenantId === access.tenantId,
    )
    .sort((left, right) =>
      left.id < right.id ? -1 : left.id > right.id ? 1 : 0,
    );
  const counts = new Map(
    returnedUnits.map((unit) => [
      unit.id,
      { unhandledAlertCount: 0, lowStockCount: 0 },
    ]),
  );

  const [alerts, products] = await Promise.all([
    deps.alerts.list(),
    deps.products.listBase(),
  ]);
  const productsById = new Map(
    products.map((product) => [product.id, product]),
  );
  for (const alert of alerts) {
    const product = productsById.get(alert.productId);
    if (!product) continue;
    const nodeId = nodeForStoreProduct(
      placement,
      alert.storeId,
      product.department,
    );
    if (nodeId === null || !returnedNodeIds.has(nodeId)) continue;
    let currentNode: OrgUnit | undefined = unitsById.get(nodeId);
    while (currentNode !== undefined && returnedNodeIds.has(currentNode.id)) {
      const count = counts.get(currentNode.id)!;
      if (alert.status === "未対応") {
        count.unhandledAlertCount += 1;
        if (
          alert.kind === "shortage-risk" ||
          alert.kind === "reorder-point-breach"
        )
          count.lowStockCount += 1;
      }
      currentNode =
        currentNode.parentId === null
          ? undefined
          : unitsById.get(currentNode.parentId);
    }
  }

  const nodes = returnedUnits.map((unit) => ({
    id: unit.id,
    name: unit.name,
    kind: unit.kind,
    parentId:
      unit.parentId !== null && returnedNodeIds.has(unit.parentId)
        ? unit.parentId
        : null,
    ...counts.get(unit.id)!,
  }));
  const visibleNodeCountInTenant = units.filter(
    (unit) =>
      unit.tenantId === access.tenantId && access.visibleNodeIds.has(unit.id),
  ).length;
  return { qualifies: visibleNodeCountInTenant >= 2, nodes };
};
