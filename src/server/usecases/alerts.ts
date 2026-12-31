import {
  alertSeverity,
  type Alert,
  type Product,
  type Sale,
  type Stock,
  requiredQuantity,
} from "../domain/types";
import {
  demandPlanningDefaults,
  dailyDemandStandardDeviation,
  daysInMonthOf,
  forecastDailyDemand,
  leadTimeDaysFor,
  leadTimeStandardDeviationDaysFor,
  monthlyDailyRates,
  normalQuantile,
  departmentGroupLabel,
  stagnationFence,
  reorderAlertKinds,
  reorderPointFor,
  safetyStockFor,
  stagnationDecision,
  targetStockFor,
  type LeadTimeObservation,
  hasLeadTimeObservations,
} from "../domain/demandPlanning";
import type { StockCount, StockoutDay } from "../domain/stockHistory";
import type { Deps, OrderHistory } from "./ports";
import {
  amountOf,
  effectiveStockOf,
  profitAmountOf,
  recommendedOrderQuantity,
} from "../domain/inventoryAmounts";

const reorderKinds: Alert["kind"][] = ["shortage-risk", "reorder-point-breach"];
import { isReturnable } from "../../orders/domain/returnPolicy";

export const returnPolicyView = (
  product: Awaited<ReturnType<Deps["products"]["get"]>>,
  asOfDate: string,
) => {
  const tradeTerm = product?.tradeTerm ?? "買切";
  const returnDeadline = product?.returnDeadline ?? null;
  const returnable = isReturnable(tradeTerm, returnDeadline, asOfDate);
  return {
    returnable,
    returnDeadline,
    returnReason: returnable ? `返品期限 ${returnDeadline}` : "返品期限 －",
  };
};

const dayOf = (iso: string) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
const daysBetween = (fromIso: string, toIso: string) =>
  (dayOf(toIso) - dayOf(fromIso)) / 86400000;
const pairKey = (storeId: string, productId: string) =>
  `${storeId}\u0000${productId}`;

export type PolicyInput = {
  products: Product[];
  stocks: Stock[];
  sales: Sale[];
  history: OrderHistory[];
  stockoutDays: StockoutDay[];
  stockCounts: StockCount[];
};

export type AlertReadData = PolicyInput & {
  alerts: Alert[];
  asOfDate: string;
  policyContext?: PolicyContext;
};

type PolicyContext = {
  productById: Map<string, Product>;
  leadTimeObservations: LeadTimeObservation[];
  suppliersByProduct: Map<string, string[]>;
  salesByPair: Map<string, Sale[]>;
  stockoutDaysByPair: Map<string, string[]>;
  policies: Map<string, StockPolicy>;
};

type StockPolicy = {
  dailyDemand: number;
  leadTimeDays: number;
  safetyStock: number;
  reorderPoint: number;
  targetStock: number;
};

const readPolicyInput = async (d: Deps): Promise<PolicyInput> => {
  const [products, stocks, sales, history, stockoutDays, stockCounts] = await Promise.all([
    d.products.listBase(),
    d.stock.list(),
    d.sales.listMonthlyTotals(),
    d.orderHistory.list(),
    d.stockHistory.listStockoutDays(),
    d.stockCounts.list(),
  ]);
  return { products, stocks, sales, history, stockoutDays, stockCounts };
};

const readAlertData = async (
  d: Deps,
  storeId?: string,
): Promise<AlertReadData> => {
  const [alerts, policyInput] = await Promise.all([
    d.alerts.list(storeId),
    readPolicyInput(d),
  ]);
  return { alerts, ...policyInput, asOfDate: new Date().toISOString().slice(0, 10) };
};

const policyContextFrom = (
  read: Pick<PolicyInput, "products" | "sales" | "history" | "stockoutDays">,
): PolicyContext => {
  const productById = new Map(read.products.map((p) => [p.id, p]));
  const salesByPair = new Map<string, Sale[]>();
  for (const sale of read.sales) {
    const key = pairKey(sale.storeId, sale.productId);
    const group = salesByPair.get(key);
    if (group) group.push(sale);
    else salesByPair.set(key, [sale]);
  }
  const stockoutDaysByPair = new Map<string, string[]>();
  for (const row of read.stockoutDays) {
    const key = pairKey(row.storeId, row.productId);
    const dates = stockoutDaysByPair.get(key);
    if (dates) dates.push(row.date);
    else stockoutDaysByPair.set(key, [row.date]);
  }
  const suppliersByProduct = new Map<string, string[]>();
  for (const row of read.history) {
    const suppliers = suppliersByProduct.get(row.productId) ?? [];
    if (!suppliers.includes(row.supplier))
      suppliersByProduct.set(row.productId, [...suppliers, row.supplier]);
  }
  const leadTimeObservations = read.history.flatMap((row) =>
    row.receivedOn === null
      ? []
      : [
          {
            productId: row.productId,
            supplier: row.supplier,
            department: productById.get(row.productId)?.department ?? "",
            days: daysBetween(row.orderedAt, row.receivedOn),
          },
        ],
  );
  return {
    productById,
    leadTimeObservations,
    suppliersByProduct,
    salesByPair,
    stockoutDaysByPair,
    policies: new Map(),
  };
};

const policyFor = (
  context: PolicyContext,
  storeId: string,
  productId: string,
  asOfDate: string,
): StockPolicy => {
  const memoKey = `${pairKey(storeId, productId)}\u0000${asOfDate}`;
  const memoized = context.policies.get(memoKey);
  if (memoized) return memoized;
  const policy = computePolicy(context, storeId, productId, asOfDate);
  context.policies.set(memoKey, policy);
  return policy;
};

const computePolicy = (
  context: PolicyContext,
  storeId: string,
  productId: string,
  asOfDate: string,
): StockPolicy => {
  const product = context.productById.get(productId);
  const forecast = forecastDailyDemand(
    monthlyDailyRates(
      context.salesByPair.get(pairKey(storeId, productId)) ?? [],
      asOfDate,
      context.stockoutDaysByPair.get(pairKey(storeId, productId)) ?? [],
    ),
  );
  const reviewPeriodDays = demandPlanningDefaults.reviewPeriodDays;
  const leadTimeDays = leadTimeDaysFor(
    context.leadTimeObservations,
    {
      productId,
      department: product?.department ?? "",
      suppliers: context.suppliersByProduct.get(productId) ?? [],
    },
    demandPlanningDefaults.defaultLeadTimeDays,
  );
  const safetyStock = safetyStockFor({
    zValue: normalQuantile(demandPlanningDefaults.serviceLevel),
    dailyDemandStandardDeviation: dailyDemandStandardDeviation(forecast.rmse, daysInMonthOf(asOfDate)),
    dailyDemand: forecast.dailyDemand,
    reviewPeriodDays,
    leadTimeDays,
    leadTimeStandardDeviationDays: leadTimeStandardDeviationDaysFor(
      context.leadTimeObservations,
      {
        productId,
        department: product?.department ?? "",
        suppliers: context.suppliersByProduct.get(productId) ?? [],
      },
    ),
  });
  const reorderPoint = reorderPointFor(
    forecast.dailyDemand,
    reviewPeriodDays,
    leadTimeDays,
    safetyStock,
  );
  return {
    dailyDemand: forecast.dailyDemand,
    leadTimeDays,
    safetyStock,
    reorderPoint,
    targetStock: targetStockFor(
      reorderPoint,
      forecast.dailyDemand,
      reviewPeriodDays,
    ),
  };
};

const returnableStagnationDays = (
  product: Product | undefined,
  asOfDate: string,
): number | null => {
  const tradeTerm = product?.tradeTerm ?? "買切";
  const returnDeadline = product?.returnDeadline ?? null;
  return returnDeadline && isReturnable(tradeTerm, returnDeadline, asOfDate)
    ? daysBetween(asOfDate, returnDeadline)
    : null;
};

const stagnationFenceFor = (
  stocks: readonly Stock[],
  context: PolicyContext,
  asOfDate: string,
): ((storeId: string, product: Product) => number) => {
  const coverDaysByGroup = new Map<string, number[]>();
  const addCoverDays = (key: string, coverDays: number) => {
    const group = coverDaysByGroup.get(key);
    if (group) group.push(coverDays);
    else coverDaysByGroup.set(key, [coverDays]);
  };
  for (const stock of stocks) {
    const product = context.productById.get(stock.productId);
    if (!product) continue;
    const dailyDemand = policyFor(context, stock.storeId, stock.productId, asOfDate).dailyDemand;
    if (dailyDemand <= 0) continue;
    const department = departmentGroupLabel(product.department);
    const coverDays = stock.onHand / dailyDemand;
    addCoverDays(`${stock.storeId}\u0000${department}`, coverDays);
    addCoverDays(`\u0000${department}`, coverDays);
  }
  const fences = new Map<string, number | null>();
  for (const [key, coverDays] of coverDaysByGroup) fences.set(key, stagnationFence(coverDays));
  return (storeId, product) => {
    const department = departmentGroupLabel(product.department);
    return (
      fences.get(`${storeId}\u0000${department}`) ??
      fences.get(`\u0000${department}`) ??
      demandPlanningDefaults.stagnationDays
    );
  };
};

export type ProductPlan = {
  targetStock: number;
  safetyStock: number;
  leadTimeDays: number;
};

export const planByProduct = async (
  d: Deps,
  asOfDate: string,
  input?: PolicyInput,
): Promise<Map<string, ProductPlan>> => {
  const read = input ?? (await readPolicyInput(d));
  const context = policyContextFrom(read);
  const storesByProduct = new Map<string, Set<string>>();
  const addPair = (productId: string, storeId: string) =>
    storesByProduct.set(
      productId,
      (storesByProduct.get(productId) ?? new Set<string>()).add(storeId),
    );
  for (const stock of read.stocks) addPair(stock.productId, stock.storeId);
  for (const key of context.salesByPair.keys()) {
    const [storeId, productId] = key.split("\u0000");
    addPair(productId, storeId);
  }
  const plans = new Map<string, ProductPlan>();
  for (const productId of context.productById.keys()) {
    const storeIds = [...(storesByProduct.get(productId) ?? [])];
    const policies = storeIds.map((storeId) =>
      policyFor(context, storeId, productId, asOfDate),
    );
    plans.set(productId, {
      targetStock: policies.reduce((sum, policy) => sum + policy.targetStock, 0),
      safetyStock: policies.reduce((sum, policy) => sum + policy.safetyStock, 0),
      leadTimeDays: policyFor(context, "", productId, asOfDate).leadTimeDays,
    });
  }
  return plans;
};

const alertRows = (alerts: Alert[], storeId?: string) =>
  storeId ? alerts.filter((alert) => alert.storeId === storeId) : alerts;

export const listAlerts = async (
  d: Deps,
  storeId?: string,
  data?: AlertReadData,
) => {
  const read = data ?? (await readAlertData(d, storeId));
  const context = read.policyContext ?? policyContextFrom(read);
  const stockByPair = new Map(
    read.stocks.map((stock) => [pairKey(stock.storeId, stock.productId), stock]),
  );
  const countsByPair = new Map<string, StockCount[]>();
  for (const count of read.stockCounts) {
    const key = pairKey(count.storeId, count.productId);
    countsByPair.set(key, [...(countsByPair.get(key) ?? []), count]);
  }
  const unitCostByProduct = new Map(
    (await d.purchaseCosts.list()).map((cost) => [cost.productId, cost.unitCost]),
  );
  return alertRows(read.alerts, storeId)
    .map((alert) => {
      const stock = stockByPair.get(pairKey(alert.storeId, alert.productId));
      const asOfDate = read.asOfDate;
      const policy = policyFor(context, alert.storeId, alert.productId, asOfDate);
      const dailyDemand = policy.dailyDemand;
      const product = context.productById.get(alert.productId);
      const onHand = stock?.onHand ?? 0;
      const inTransit = stock?.inTransit ?? 0;
      const onOrder = stock?.onOrder ?? 0;
      const effectiveStock = effectiveStockOf(onHand, onOrder + inTransit);
      const unitCost = unitCostByProduct.get(alert.productId) ?? null;
      const price = product?.price ?? 0;
      const quantity = reorderKinds.includes(alert.kind)
        ? recommendedOrderQuantity(policy.targetStock, effectiveStock)
        : onHand;
      return {
        ...alert,
        stockDays:
          stock && dailyDemand > 0 ? stock.onHand / dailyDemand : null,
        ...returnPolicyView(product, asOfDate),
        price,
        unitCost,
        effectiveStock,
        targetStock: policy.targetStock,
        quantity,
        stockValueAmount: amountOf(onHand, unitCost),
        purchaseAmount: amountOf(quantity, unitCost),
        profitAmount: profitAmountOf(quantity, price, unitCost),
        ...(reorderKinds.includes(alert.kind) ? { reorderBreakdown: {
          onHand, inTransit, onOrder, effectiveStock,
          dailyDemand, reviewPeriodDays: demandPlanningDefaults.reviewPeriodDays, leadTimeDays: policy.leadTimeDays,
          leadTimeSource: hasLeadTimeObservations(context.leadTimeObservations, { productId: alert.productId, department: product?.department ?? "", suppliers: context.suppliersByProduct.get(alert.productId) ?? [] }) ? "observed" as const : "default" as const,
          serviceLevel: demandPlanningDefaults.serviceLevel, safetyStock: policy.safetyStock, reorderPoint: policy.reorderPoint, targetStock: policy.targetStock,
          orderQuantity: recommendedOrderQuantity(policy.targetStock, effectiveStock),
        } } : {}),
        stockCounts: [...(countsByPair.get(pairKey(alert.storeId, alert.productId)) ?? [])].sort((a, b) => b.countedOn.localeCompare(a.countedOn)),
      };
    })
    .sort((a, b) => alertSeverity[b.kind] - alertSeverity[a.kind]);
};

export const setAlertStatus = async (
  d: Deps,
  id: string,
  status: Alert["status"],
) => {
  const before = await d.alerts.get(id);
  if (!before) return undefined;
  const after = await d.alerts.updateStatus(id, status);
  if (after) await d.actions.append("alert", id, before, after);
  return after;
};

export const recomputeAlerts = async (
  d: Deps,
  computationDate = new Date(),
): Promise<AlertReadData> => {
  const data = await readAlertData(d);
  const context = policyContextFrom(data);
  data.policyContext = context;
  const asOfDate = computationDate.toISOString().slice(0, 10);
  data.asOfDate = asOfDate;
  const day = Date.UTC(
    computationDate.getUTCFullYear(),
    computationDate.getUTCMonth(),
    computationDate.getUTCDate(),
  );
  const alerts = data.alerts;
  const fenceFor = stagnationFenceFor(data.stocks, context, asOfDate);
  const stocksByProduct = new Map<string, Stock[]>();
  for (const stock of data.stocks) {
    const stocks = stocksByProduct.get(stock.productId);
    if (stocks) stocks.push(stock);
    else stocksByProduct.set(stock.productId, [stock]);
  }
  const alertsByPair = new Map<string, Alert[]>();
  const staleAlertIds: string[] = [];
  for (const alert of alerts) {
    const key = pairKey(alert.storeId, alert.productId);
    const rows = alertsByPair.get(key);
    if (rows) rows.push(alert);
    else alertsByPair.set(key, [alert]);
  }
  for (const product of data.products)
    for (const stock of stocksByProduct.get(product.id) ?? []) {
      const policy = policyFor(context, stock.storeId, product.id, asOfDate);
      const kinds: Alert["kind"][] = [
        ...reorderAlertKinds({
          onHand: stock.onHand,
          inTransit: stock.inTransit,
          onOrder: stock.onOrder,
          dailyDemand: policy.dailyDemand,
          leadTimeDays: policy.leadTimeDays,
          reorderPoint: policy.reorderPoint,
        }),
      ];
      if (
        stagnationDecision({
          onHand: stock.onHand,
          dailyDemand: policy.dailyDemand,
          thresholdDays:
            returnableStagnationDays(product, asOfDate) ??
            fenceFor(stock.storeId, product),
        })
      )
        kinds.push("stagnation");
      if (
        product.tradeTerm === "中古買取" &&
        product.marketPrice != null &&
        product.marketPrice > 0 &&
        Math.abs(product.price - product.marketPrice) / product.marketPrice >
          0.15
      )
        kinds.push("price-drift");
      const deadline = product.returnDeadline
        ? Date.parse(`${product.returnDeadline}T00:00:00Z`)
        : NaN;
      const days = (deadline - day) / 86400000;
      if (
        ["新刊委託", "長期委託"].includes(product.tradeTerm ?? "") &&
        Number.isFinite(days) &&
        days >= 0 &&
        days <= 30
      )
        kinds.push("return-deadline");
      const existing = alertsByPair.get(pairKey(stock.storeId, product.id)) ?? [];
      for (const previous of existing.filter((alert) =>
        ["shortage-risk", "reorder-point-breach", "stagnation", "price-drift", "return-deadline", "returnable"].includes(alert.kind),
      ))
        if (!kinds.includes(previous.kind)) {
          staleAlertIds.push(previous.id);
          alerts.splice(alerts.indexOf(previous), 1);
          existing.splice(existing.indexOf(previous), 1);
        }
      for (const kind of kinds)
        if (!existing.some((alert) => alert.kind === kind)) {
          const created: Alert = {
            id: crypto.randomUUID(),
            kind,
            productId: product.id,
            storeId: stock.storeId,
            status: "未対応",
            createdAt: computationDate.toISOString(),
          };
          await d.alerts.save(created);
          alerts.push(created);
          existing.push(created);
        }
    }
  await d.alerts.deleteMany(staleAlertIds);
  return data;
};

export const createOrderFromAlert = async (
  d: Deps,
  id: string,
  asOfDate = new Date().toISOString().slice(0, 10),
) => {
  const a = await d.alerts.get(id);
  if (!a || !["shortage-risk", "reorder-point-breach"].includes(a.kind))
    throw new Error("このアラートは発注できません");
  const p = await d.products.get(a.productId);
  const s = (await d.stock.list(a.storeId, p?.id))[0];
  if (!p || !s) throw new Error("商品または在庫が見つかりません");
  const policy = policyFor(
    policyContextFrom(await readPolicyInput(d)),
    a.storeId,
    p.id,
    asOfDate,
  );
  const orderNumber = `O-${String(await d.orders.nextOrderNumber()).padStart(3, "0")}`;
  const order = {
    id: orderNumber,
    displayNumber: orderNumber,
    storeId: a.storeId,
    status: (a.kind === "shortage-risk" ? "承認待ち" : "提案") as
      | "承認待ち"
      | "提案",
    supplier: "仕入先未確定",
    createdAt: new Date().toISOString().slice(0, 10),
    lines: [
      {
        productId: p.id,
        quantity: requiredQuantity(
          policy.targetStock,
          s.onHand,
          s.inTransit,
          s.onOrder,
        ),
        unitPrice: p.price,
      },
    ],
  };
  await d.orders.save(order);
  await d.actions.append("order", order.id, null, order);
  return order;
};

export const inventoryRowsForAccess = async (d: Deps, asOfDate: string) => {
  const read = await readAlertData(d);
  const context = policyContextFrom(read);
  const [stores, costs] = await Promise.all([d.stores.list(), d.purchaseCosts.list()]);
  const storeNameById = new Map(stores.map((store) => [store.id, store.name]));
  const unitCostByProduct = new Map(costs.map((cost) => [cost.productId, cost.unitCost]));
  return read.stocks.map((stock) => {
    const product = context.productById.get(stock.productId);
    const unitCost = unitCostByProduct.get(stock.productId) ?? null;
    const dailyDemand = policyFor(context, stock.storeId, stock.productId, asOfDate).dailyDemand;
    return {
      storeId: stock.storeId,
      storeName: storeNameById.get(stock.storeId) ?? "",
      productId: stock.productId,
      productName: product?.name ?? "",
      onHand: stock.onHand,
      onOrder: stock.onOrder,
      effectiveStock: effectiveStockOf(stock.onHand, stock.onOrder + stock.inTransit),
      unitCost,
      stockValueAmount: amountOf(stock.onHand, unitCost),
      stockDays: dailyDemand > 0 ? stock.onHand / dailyDemand : null,
    };
  });
};
export type InventoryRow = Awaited<ReturnType<typeof inventoryRowsForAccess>>[number];
