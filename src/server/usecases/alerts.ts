import {
  alertSeverity,
  requiredQuantity,
  type Alert,
  type Product,
  type Stock,
} from "../domain/types";
import {
  demandPlanningDefaults,
  dailyDemandStandardDeviation,
  daysInMonthOf,
  forecastDailyDemand,
  leadTimeDaysFor,
  leadTimeStandardDeviationDaysFor,
  originMonthlyDailyRates,
  normalQuantile,
  departmentGroupLabel,
  stagnationFence,
  reorderAlertKinds,
  reorderPointFor,
  safetyStockFor,
  stagnationDecision,
  targetStockFor,
  regularDemandSummary,
  type LeadTimeObservation,
  hasLeadTimeObservations,
  type DemandRow,
} from "../domain/demandPlanning";
import { applyTrendCorrection, prepareTrendCorrection, saleWeekState, type TrendCorrectionPreparation } from "../domain/salesTrend";
import type { StockCount, StockoutDay } from "../domain/stockHistory";
import type { Deps, GoogleTrendRow, OrderHistory } from "./ports";
import { googleTrendsSearchTermOf } from "../domain/googleTrendsTerm";
import { amountOf, effectiveStockOf, profitAmountOf, recommendedOrderQuantity } from "../domain/inventoryAmounts";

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
  demand: DemandRow[];
  stockoutDays: StockoutDay[];
  history: OrderHistory[];
  googleTrends?: GoogleTrendRow[];
  categoryTerms?: { category: string; searchTerm: string }[];
  stockCounts?: StockCount[];
  sales?: Pick<import("../domain/types").Sale, "storeId" | "productId" | "soldOn" | "quantity">[];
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
  demandByPair: Map<string, DemandRow[]>;
  salesByPair: Map<string, Pick<import("../domain/types").Sale, "storeId" | "productId" | "soldOn" | "quantity">[]>;
  stockoutDaysByPair: Map<string, string[]>;
  googleTrendsByProduct: Map<string, GoogleTrendRow[]>;
  pairWindows: Map<string, PairWindow>;
  trendFactors: WeakMap<readonly (readonly string[])[], Map<string, number>>;
  trendPreparations: Map<string, TrendCorrectionPreparation>;
  policies: Map<string, StockPolicy>;
  demandForecastEnabled: boolean;
};

type PairWindow = {
  sales: { soldOn: string; quantity: number }[];
  recent4WeeksSales?: number;
  previous4WeeksSales?: number;
  regularForecast: ReturnType<typeof regularDemandSummary>["forecast"];
  usedDaysByMonth: string[][];
};

type StockPolicy = {
  dailyDemand: number | null;
  leadTimeDays: number;
  safetyStock: number | null;
  reorderPoint: number | null;
  targetStock: number | null;
};

const readPolicyInput = async (d: Deps, asOfDate: string, demandForecastEnabled: boolean): Promise<PolicyInput> => {
  const products = await d.products.listBase();
  const stocks = await d.stock.list();
  const [demand, sales, history, googleTrends, categoryTerms, stockCounts, stockoutDays] = await Promise.all([
    demandForecastEnabled ? d.sales.listDemandSales(asOfDate) : Promise.resolve([]),
    demandForecastEnabled ? Promise.resolve([]) : d.sales.listMonthlyTotals(),
    d.orderHistory.list(),
    demandForecastEnabled ? d.googleTrends.listAll() : Promise.resolve([]),
    demandForecastEnabled ? d.googleTrends.listCategoryTerms() : Promise.resolve([]),
    d.stockCounts.list(),
    d.stockHistory.listStockoutDays(),
  ]);
  return { products, stocks, demand, sales, history, googleTrends, categoryTerms, stockCounts, stockoutDays };
};

const readAlertData = async (
  d: Deps,
  storeId: string | undefined,
  asOfDate = new Date().toISOString().slice(0, 10),
  demandForecastEnabled: boolean,
): Promise<AlertReadData> => {
  const alerts = await d.alerts.list(storeId);
  return {
    alerts,
    asOfDate,
    ...(await readPolicyInput(d, asOfDate, demandForecastEnabled)),
  };
};

const policyContextFrom = (
  read: Pick<PolicyInput, "products" | "demand" | "sales" | "history" | "googleTrends" | "categoryTerms" | "stockoutDays">,
  demandForecastEnabled: boolean,
): PolicyContext => {
  const productById = new Map(read.products.map((p) => [p.id, p]));
  const demandByPair = new Map<string, DemandRow[]>();
  for (const row of read.demand) {
    const key = pairKey(row.storeId, row.productId);
    const group = demandByPair.get(key);
    if (group) group.push(row);
    else demandByPair.set(key, [row]);
  }
  const salesByPair = new Map<string, Pick<import("../domain/types").Sale, "storeId" | "productId" | "soldOn" | "quantity">[]>();
  for (const sale of read.sales ?? []) {
    const key = pairKey(sale.storeId, sale.productId);
    salesByPair.set(key, [...(salesByPair.get(key) ?? []), sale]);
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
  const googleTrendsByProduct = new Map<string, GoogleTrendRow[]>();
  for (const product of read.products) {
    const term = googleTrendsSearchTermOf({ netTrendTerm: product.netTrendTerm, category: product.department }, read.categoryTerms ?? []);
    const rows = (read.googleTrends ?? []).filter((row) => row.searchTerm === term);
    if (rows.length === 0) continue;
    googleTrendsByProduct.set(product.id, rows);
  }
  return {
    productById,
    leadTimeObservations,
    suppliersByProduct,
    demandByPair,
    salesByPair,
    stockoutDaysByPair,
    googleTrendsByProduct,
    pairWindows: new Map(),
    trendFactors: new WeakMap(),
    trendPreparations: new Map(),
    policies: new Map(),
    demandForecastEnabled,
  };
};

const pairWindowFor = (
  context: PolicyContext,
  storeId: string,
  productId: string,
  asOfDate: string,
): PairWindow => {
  const key = `${pairKey(storeId, productId)}\u0000${asOfDate}`;
  const memoized = context.pairWindows.get(key);
  if (memoized) return memoized;
  const product = context.productById.get(productId);
  const pairSales = context.demandByPair.get(pairKey(storeId, productId)) ?? [];
  let recent4WeeksSales = 0;
  let previous4WeeksSales = 0;
  const saleWeeks = new Set<string>();
  const sales: { soldOn: string; quantity: number }[] = [];
  for (const row of pairSales) {
    recent4WeeksSales += row.recent4;
    previous4WeeksSales += row.previous4;
    if (saleWeekState(row, product?.price ?? 0) === "sale") saleWeeks.add(row.weekStart);
    if (row.nextMonthFirstSoldOn === null) sales.push({ soldOn: row.firstSoldOn, quantity: row.quantity });
    else {
      sales.push({ soldOn: row.firstSoldOn, quantity: row.quantity - row.nextMonthQuantity });
      sales.push({ soldOn: row.nextMonthFirstSoldOn, quantity: row.nextMonthQuantity });
    }
  }
  const stockoutDates = context.stockoutDaysByPair.get(pairKey(storeId, productId)) ?? [];
  const demandSummary = regularDemandSummary(sales, saleWeeks, asOfDate, stockoutDates);
  const pairWindow = {
    sales,
    recent4WeeksSales,
    previous4WeeksSales,
    regularForecast: demandSummary.forecast,
    usedDaysByMonth: demandSummary.usedDaysByMonth,
  };
  context.pairWindows.set(key, pairWindow);
  return pairWindow;
};

const trendFactorFor = (
  context: PolicyContext,
  productId: string,
  asOfDate: string,
  usedDaysByMonth: readonly (readonly string[])[],
): number => {
  const memoByProduct = context.trendFactors.get(usedDaysByMonth) ?? new Map<string, number>();
  context.trendFactors.set(usedDaysByMonth, memoByProduct);
  const key = `${productId}\u0000${asOfDate}`;
  const memoized = memoByProduct.get(key);
  if (memoized !== undefined) return memoized;
  const trendRows = context.googleTrendsByProduct.get(productId) ?? [];
  const preparationKey = `${productId}\u0000${asOfDate}`;
  const preparation = context.trendPreparations.get(preparationKey) ?? prepareTrendCorrection(
    trendRows.map((row) => ({ weekStart: row.weekStart, value: row.value })),
    asOfDate,
  );
  context.trendPreparations.set(preparationKey, preparation);
  const trend = applyTrendCorrection(preparation, usedDaysByMonth);
  const factor = trend.state === "ok" ? trend.factor : 1;
  memoByProduct.set(key, factor);
  return factor;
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
  const pairWindow = pairWindowFor(context, storeId, productId, asOfDate);
  const forecast = context.demandForecastEnabled
    ? pairWindow.regularForecast
    : forecastDailyDemand(originMonthlyDailyRates(
        context.salesByPair.get(pairKey(storeId, productId)) ?? [],
        asOfDate,
        context.stockoutDaysByPair.get(pairKey(storeId, productId)) ?? [],
      ));
  const dailyDemand = forecast === null ? null : context.demandForecastEnabled
    ? forecast.dailyDemand * trendFactorFor(context, productId, asOfDate, pairWindow.usedDaysByMonth)
    : forecast.dailyDemand;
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
  const safetyStock = dailyDemand === null ? null : safetyStockFor({
    zValue: normalQuantile(demandPlanningDefaults.serviceLevel),
    dailyDemandStandardDeviation: dailyDemandStandardDeviation(forecast!.rmse, daysInMonthOf(asOfDate)),
    dailyDemand: forecast!.dailyDemand,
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
  const reorderPoint = dailyDemand === null || safetyStock === null ? null : reorderPointFor(
    dailyDemand,
    reviewPeriodDays,
    leadTimeDays,
    safetyStock,
  );
  return {
    dailyDemand,
    leadTimeDays,
    safetyStock,
    reorderPoint,
    targetStock: reorderPoint === null || dailyDemand === null ? null : targetStockFor(
      reorderPoint,
      dailyDemand,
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
    if (dailyDemand === null || dailyDemand <= 0) continue;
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
  targetStock: number | null;
  safetyStock: number | null;
  leadTimeDays: number;
};

export type AlertOutput = Alert & {
  stockDays: number | null;
  recent4WeeksSales?: number;
  previous4WeeksSales?: number;
  price: number;
  unitCost: number | null;
  effectiveStock: number;
  targetStock: number;
  quantity: number;
  stockValueAmount: number | null;
  purchaseAmount: number | null;
  profitAmount: number | null;
  reorderBreakdown?: import("../domain/types").ReorderBreakdown;
  stockCounts?: StockCount[];
};

export const planByProduct = async (
  d: Deps,
  asOfDate: string,
  input: PolicyInput | undefined,
  demandForecastEnabled: boolean,
): Promise<Map<string, ProductPlan>> => {
  const read = input ?? (await readPolicyInput(d, asOfDate, demandForecastEnabled));
  const context = policyContextFrom(read, demandForecastEnabled);
  const storesByProduct = new Map<string, Set<string>>();
  const addPair = (productId: string, storeId: string) =>
    storesByProduct.set(
      productId,
      (storesByProduct.get(productId) ?? new Set<string>()).add(storeId),
    );
  for (const stock of read.stocks) addPair(stock.productId, stock.storeId);
  for (const key of context.demandByPair.keys()) {
    const [storeId, productId] = key.split("\u0000");
    addPair(productId, storeId);
  }
  const plans = new Map<string, ProductPlan>();
  for (const productId of context.productById.keys()) {
    const storeIds = [...(storesByProduct.get(productId) ?? [])];
    const policies = (storeIds.length > 0 ? storeIds : [""]).map((storeId) =>
      policyFor(context, storeId, productId, asOfDate),
    );
    plans.set(productId, {
      targetStock: policies.every((policy) => policy.targetStock !== null)
        ? policies.reduce((sum, policy) => sum + policy.targetStock!, 0)
        : null,
      safetyStock: policies.every((policy) => policy.safetyStock !== null)
        ? policies.reduce((sum, policy) => sum + policy.safetyStock!, 0)
        : null,
      leadTimeDays: policyFor(context, "", productId, asOfDate).leadTimeDays,
    });
  }
  return plans;
};

const alertRows = (alerts: Alert[], storeId?: string) =>
  storeId ? alerts.filter((alert) => alert.storeId === storeId) : alerts;

export const listAlerts = async (
  d: Deps,
  storeId: string | undefined,
  data: AlertReadData | undefined,
  demandForecastEnabled: boolean,
): Promise<AlertOutput[]> => {
  const read = data ?? (await readAlertData(d, storeId, new Date().toISOString().slice(0, 10), demandForecastEnabled));
  const context = read.policyContext ?? policyContextFrom(read, demandForecastEnabled);
  const stockByPair = new Map(
    read.stocks.map((stock) => [pairKey(stock.storeId, stock.productId), stock]),
  );
  const unitCostByProduct = new Map(
    (await d.purchaseCosts.list()).map((cost) => [cost.productId, cost.unitCost]),
  );
  const countsByPair = new Map<string, StockCount[]>();
  for (const count of read.stockCounts ?? []) {
    const key = pairKey(count.storeId, count.productId);
    countsByPair.set(key, [...(countsByPair.get(key) ?? []), count]);
  }
  const result = alertRows(read.alerts, storeId)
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
        ? policy.targetStock === null ? 0 : recommendedOrderQuantity(policy.targetStock, effectiveStock)
        : onHand;
      const pairWindow = pairWindowFor(context, alert.storeId, alert.productId, asOfDate);
      return {
        ...alert,
        stockDays: stock && dailyDemand !== null && dailyDemand > 0 ? stock.onHand / dailyDemand : null,
        ...returnPolicyView(product, asOfDate),
        price,
        unitCost,
        effectiveStock,
        targetStock: policy.targetStock === null ? 0 : policy.targetStock,
        quantity,
        stockValueAmount: amountOf(onHand, unitCost),
        purchaseAmount: amountOf(quantity, unitCost),
        profitAmount: profitAmountOf(quantity, price, unitCost),
        ...(context.demandForecastEnabled ? { recent4WeeksSales: pairWindow.recent4WeeksSales, previous4WeeksSales: pairWindow.previous4WeeksSales } : {}),
        ...(reorderKinds.includes(alert.kind)
          ? {
              reorderBreakdown: {
                onHand,
                inTransit,
                onOrder,
                effectiveStock,
                dailyDemand,
                reviewPeriodDays: demandPlanningDefaults.reviewPeriodDays,
                leadTimeDays: policy.leadTimeDays,
                leadTimeSource: hasLeadTimeObservations(context.leadTimeObservations, {
                  productId: alert.productId,
                  department: product?.department ?? "",
                  suppliers: context.suppliersByProduct.get(alert.productId) ?? [],
                })
                  ? ("observed" as const)
                  : ("default" as const),
                serviceLevel: demandPlanningDefaults.serviceLevel,
                safetyStock: policy.safetyStock,
                reorderPoint: policy.reorderPoint,
                targetStock: policy.targetStock,
                orderQuantity:
                  policy.targetStock === null
                    ? null
                    : recommendedOrderQuantity(policy.targetStock, effectiveStock),
              },
            }
          : {}),
        stockCounts: [...(countsByPair.get(pairKey(alert.storeId, alert.productId)) ?? [])].sort(
          (a, b) => b.countedOn.localeCompare(a.countedOn),
        ),
      };
    })
    .sort((a, b) => alertSeverity[b.kind] - alertSeverity[a.kind]);
  return result;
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
  demandForecastEnabled: boolean,
): Promise<AlertReadData> => {
  const asOfDate = computationDate.toISOString().slice(0, 10);
  const data = await readAlertData(d, undefined, asOfDate, demandForecastEnabled);
  const context = policyContextFrom(data, demandForecastEnabled);
  data.policyContext = context;
  const day = Date.UTC(
    computationDate.getUTCFullYear(),
    computationDate.getUTCMonth(),
    computationDate.getUTCDate(),
  );
  const alerts = data.alerts;
  const deletedIds: string[] = [];
  const insertedAlerts: Alert[] = [];
  const fenceFor = stagnationFenceFor(data.stocks, context, asOfDate);
  const stocksByProduct = new Map<string, Stock[]>();
  for (const stock of data.stocks) {
    const stocks = stocksByProduct.get(stock.productId);
    if (stocks) stocks.push(stock);
    else stocksByProduct.set(stock.productId, [stock]);
  }
  const alertsByPair = new Map<string, Alert[]>();
  for (const alert of alerts) {
    const key = pairKey(alert.storeId, alert.productId);
    const rows = alertsByPair.get(key);
    if (rows) rows.push(alert);
    else alertsByPair.set(key, [alert]);
  }
  for (const product of data.products)
    for (const stock of stocksByProduct.get(product.id) ?? []) {
      const policy = policyFor(context, stock.storeId, product.id, asOfDate);
      const kinds: Alert["kind"][] = demandForecastEnabled && (policy.dailyDemand === null || policy.reorderPoint === null)
        ? []
        : [...reorderAlertKinds({
            onHand: stock.onHand,
            inTransit: stock.inTransit,
            onOrder: stock.onOrder,
            dailyDemand: policy.dailyDemand!,
            leadTimeDays: policy.leadTimeDays,
            reorderPoint: policy.reorderPoint!,
          })];
      if (
        (!demandForecastEnabled || returnableStagnationDays(product, asOfDate) === null) &&
        stagnationDecision({
          onHand: stock.onHand,
          dailyDemand: policy.dailyDemand ?? 0,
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
        ["shortage-risk", "reorder-point-breach", "stagnation", "price-drift", "return-deadline", "returnable"].includes(
          alert.kind,
        ),
      ))
        if (!kinds.includes(previous.kind)) {
          if (demandForecastEnabled) deletedIds.push(previous.id);
          else await d.alerts.delete(previous.id);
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
          if (demandForecastEnabled) insertedAlerts.push(created);
          else await d.alerts.save(created);
          alerts.push(created);
          existing.push(created);
        }
    }
  if (demandForecastEnabled) await d.alerts.applyDerivedChanges(deletedIds, insertedAlerts);
  return data;
};

export const createOrderFromAlert = async (d: Deps, id: string, asOfDate: string | undefined, demandForecastEnabled: boolean) => {
  const a = await d.alerts.get(id);
  if (!a || !["shortage-risk", "reorder-point-breach"].includes(a.kind))
    throw new Error("このアラートは発注できません");
  const p = await d.products.get(a.productId);
  const s = (await d.stock.list(a.storeId, p?.id))[0];
  if (!p || !s) throw new Error("商品または在庫が見つかりません");
  const effectiveAsOf = asOfDate ?? new Date().toISOString().slice(0, 10);
  const policy = policyFor(
    policyContextFrom(await readPolicyInput(d, effectiveAsOf, demandForecastEnabled), demandForecastEnabled),
    a.storeId,
    p.id,
    effectiveAsOf,
  );
  if (policy.targetStock === null) throw new Error("需要実績がないため発注できません");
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

export const inventoryRowsForAccess = async (d: Deps, asOfDate: string, demandForecastEnabled: boolean) => {
  const read = await readAlertData(d, undefined, asOfDate, demandForecastEnabled);
  const context = policyContextFrom(read, demandForecastEnabled);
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
      stockDays: dailyDemand !== null && dailyDemand > 0 ? stock.onHand / dailyDemand : null,
    };
  });
};
export type InventoryRow = Awaited<ReturnType<typeof inventoryRowsForAccess>>[number];
