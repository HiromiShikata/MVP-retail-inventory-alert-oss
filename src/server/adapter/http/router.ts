import {
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from "../../domain/errors";
import type { Deps, StoreWithOrgUnit } from "../../usecases/ports";
import type { Product, Sale, Stock } from "../../domain/types";
import type { PermissionId } from "../../domain/permissions";
import { descendantIds } from "../../domain/orgTree";
import {
  csvRows,
  validAlertStatus,
  validOrderTransition,
} from "../../domain/types";
import {
  createOrderFromAlert,
  listAlerts,
  planByProduct,
  recomputeAlerts,
  inventoryRowsForAccess,
  setAlertStatus,
} from "../../usecases/alerts";
import { createVoucher } from "../../usecases/vouchers";
import {
  allProductsRates,
} from "../../domain/productMetrics";

import { detectImportFormat, parseCsvRecords } from "../../domain/salesImport";
import { importSalesAndPurchases, purchaseImportFormats } from "../../usecases/salesImport";
import { importStoreRejectionReason } from "../../usecases/importStoreRejectionReason";
import { getProductNetTrend, netTrendRepositoryAt } from "../../usecases/getNetTrend";
import { getStoreProductStock } from "../../usecases/storeProductStock";
import { stockoutRateOf, type StockDay } from "../../domain/stockHistory";
import { demandRowsOf, salesWithinWindow, soldUnitsStockDays } from "../../domain/demandPlanning";
import { dashboardForAccess } from "../../usecases/dashboard";
import { rebuildPurchaseCostsFromImports } from "../../usecases/purchaseCosts";
import { parseAsOf } from "../../domain/asOf";
import { recordsAsOf } from "../../domain/asOf";
import { amountOutlookRows, productAmountOutlook } from "../../usecases/amountOutlook";
import { stockAsOf } from "../../domain/stockMovements";
import { productsAsOf } from "../../usecases/asOfProducts";
import type { OrderHistory } from "../../usecases/ports";
import { overviewForAccess, overviewForAccessAt } from "../../usecases/overview";
import { getProductDemandForecast } from "../../usecases/getProductDemandForecast";

type ScopedOrgUnitDeps = Deps["orgUnits"] & {
  requirePermission(permission: PermissionId): void;
};
type OrganizationStoreDeps = Deps["stores"] & {
  listForOrganization(): Promise<StoreWithOrgUnit[]>;
};
const scopedOrgUnits = (deps: Deps) => deps.orgUnits as ScopedOrgUnitDeps;
const nonEmptyString = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length > 0;
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json;charset=utf-8" },
  });
const withoutDemandForecastFields = <T extends Record<string, unknown>>(value: T): Omit<T, "recent4WeeksSales" | "previous4WeeksSales" | "recentWeeklySales"> => {
  const origin = { ...value };
  for (const key of ["recent4WeeksSales", "previous4WeeksSales", "recentWeeklySales"]) delete origin[key];
  return origin as Omit<T, "recent4WeeksSales" | "previous4WeeksSales" | "recentWeeklySales">;
};
const body = async (r: Request) => r.json() as Promise<Record<string, unknown>>;
const realDateOrNull = (value: unknown): string | null => {
  const text = String(value ?? "").trim().replaceAll("/", "-");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const date = new Date(`${text}T00:00:00Z`);
  return date.getUTCFullYear() === Number(text.slice(0, 4)) && date.getUTCMonth() + 1 === Number(text.slice(5, 7)) && date.getUTCDate() === Number(text.slice(8, 10)) ? text : null;
};
const normalizeImportDate = (value: unknown) => {
  const text = String(value ?? "").trim().replaceAll("/", "-");
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(text);
  return match ? `${match[1]}-${match[2].padStart(2, "0")}-${match[3].padStart(2, "0")}` : text.slice(0, 10);
};
const japanDateOf = (instant: Date) => new Date(instant.getTime() + 9 * 3600000).toISOString().slice(0, 10);
const firstDateForStockoutSummary = (endDate: string) => new Date(Date.parse(`${endDate}T00:00:00Z`) - 27 * 86400000).toISOString().slice(0, 10);
const stockoutRateForSummary = (input: {
  sales: readonly Sale[];
  stocks: readonly Stock[];
  history: readonly StockDay[];
  endDate: string;
  storeId?: string;
}) => {
  const firstDate = firstDateForStockoutSummary(input.endDate);
  const recentSales = input.sales.filter((sale) => {
    if (sale.quantity <= 0 || (input.storeId && sale.storeId !== input.storeId)) return false;
    return sale.soldOn >= firstDate && sale.soldOn <= input.endDate;
  });
  const history = input.history.filter((row) => row.date <= input.endDate && (!input.storeId || row.storeId === input.storeId));
  const stocks = input.stocks.filter((stock) => !input.storeId || stock.storeId === input.storeId);
  const soldPairs = [...new Map(recentSales.map((sale) => [`${sale.storeId}\u0000${sale.productId}`, { storeId: sale.storeId, productId: sale.productId }])).values()];
  return stockoutRateOf({ soldPairs, latestStocks: stocks, history });
};
const orderHistoryAsOf = (history: OrderHistory[], asOf: string) =>
  history
    .filter((row) => row.orderedAt.slice(0, 10) <= asOf)
    .map((row) => ({ ...row, receivedOn: row.receivedOn !== null && row.receivedOn > asOf ? null : row.receivedOn }));

export async function handleApi(request: Request, deps: Deps, now: () => Date = () => new Date(), timePointEnabled = true, importPurchaseEnabled = false, demandForecastEnabled = false) {
  try {
    const u = new URL(request.url),
      parts = u.pathname.split("/").filter(Boolean),
      resource = parts[1];
    let id = parts[2];
    if (id !== undefined) {
      try {
        id = decodeURIComponent(id);
      } catch {
        return json({ error: "Invalid resource id" }, 400);
      }
    }
    const asOfResult = parseAsOf(u.searchParams.get("asOf"));
    if (!asOfResult.ok) return json({ error: asOfResult.message }, 400);
    const asOf = asOfResult.asOf;
    const asOfRead = async () => {
      if (!asOf) return undefined;
      const [movements, sales, googleTrendRows, categoryTerms, stockoutDays] = await Promise.all([
        deps.stockMovements!.list(undefined, undefined, asOf),
        deps.sales.list(),
        deps.googleTrends.listAll(),
        deps.googleTrends.listCategoryTerms(),
        deps.stockHistory.listStockoutDays(),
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
      const latestIngestedSoldOn = sales.reduce((latest, sale) => sale.soldOn > latest ? sale.soldOn : latest, asOf);
      return { stocks, sales: datedSales, allSales: sales, latestIngestedSoldOn, monthlySales, googleTrendRows, categoryTerms, stockoutDays: stockoutDays.filter((row) => row.date <= asOf) };
    };
    const datedAlertDeps = async () => {
      if (!asOf) return { deps, read: undefined };
      const read = await asOfRead();
      const stockoutDays = await deps.stockHistory.listStockoutDays();
      const datedDeps = {
        ...deps,
        actions: deps.actions,
        stock: {
          ...deps.stock,
          list: async (storeId?: string, productId?: string) =>
            read!.stocks.filter(
              (stock) =>
                (!storeId || stock.storeId === storeId) &&
                (!productId || stock.productId === productId),
            ),
        },
        sales: {
          ...deps.sales,
          list: async () => read!.sales,
          listDemandSales: async () => demandRowsOf(read!.sales, asOf, demandForecastEnabled),
          listMonthlyTotals: async () => read!.monthlySales(),
        },
        orderHistory: {
          ...deps.orderHistory,
          list: async () => orderHistoryAsOf(await deps.orderHistory.list(), asOf),
        },
        stockHistory: {
          ...deps.stockHistory,
          listStockoutDays: async () =>
            stockoutDays.filter((row) => row.date <= asOf),
        },
      } as Deps;
      return { deps: datedDeps, read };
    };
    if (request.method === "GET" && resource === "amount-outlook" && !id && deps.salesAmounts !== undefined)
      return json(await amountOutlookRows(deps, { asOf, storeId: u.searchParams.get("storeId") ?? undefined, timePointEnabled }));
    if (request.method === "GET" && resource === "products" && parts[3] === "amount-outlook" && id && deps.salesAmounts !== undefined) {
      const value = await productAmountOutlook(deps, { productId: id, asOf, storeId: u.searchParams.get("storeId") ?? undefined, timePointEnabled });
      return value ? json(value) : json({ error: "Not found" }, 404);
    }
    if (request.method === "GET" && u.pathname === "/api/overview" && asOf) {
      const units = await deps.orgUnits.listAll();
      const stores = await (deps.stores.listWithOrgUnit?.() ?? deps.stores.list());
      const placement = {
        storeNodeIds: new Map(stores.map((store) => [store.id, (store as typeof store & { orgUnitId?: string | null }).orgUnitId ?? `OU-${store.id}`])),
        departmentNodeIds: new Map(stores.map((store) => [store.id, new Map(store.departments.flatMap((department) => {
          const storeNodeId = (store as typeof store & { orgUnitId?: string | null }).orgUnitId ?? `OU-${store.id}`;
          return units.some((unit) => unit.id === `${storeNodeId}-${department}`)
            ? [[department, `${storeNodeId}-${department}`] as [string, string]]
            : [];
        }))])),
      };
      const access = { user: { id: "as-of", displayName: "as-of", roleId: "as-of", roleName: "as-of" }, permissions: ["data.read" as PermissionId], tenantId: units[0]?.tenantId ?? null, visibleNodeIds: new Set(units.map((unit) => unit.id)), placement };
      return json(await overviewForAccessAt(deps, access, units, asOf, demandForecastEnabled));
    }
    if (request.method === "GET" && u.pathname === "/api/overview" && "requirePermission" in deps.orgUnits) {
      const units = await deps.orgUnits.listAll();
      const stores = await (deps.stores.listWithOrgUnit?.() ?? deps.stores.list());
      const placement = {
        storeNodeIds: new Map(stores.map((store) => [store.id, (store as typeof store & { orgUnitId?: string | null }).orgUnitId ?? `OU-${store.id}`])),
        departmentNodeIds: new Map(),
      };
      const access = { user: { id: "current", displayName: "current", roleId: "current", roleName: "current" }, permissions: [], tenantId: units[0]?.tenantId ?? null, visibleNodeIds: new Set(units.map((unit) => unit.id)), placement };
      return json(await overviewForAccess(deps, access, units));
    }
    if (resource === "org-units") {
      const orgUnits = scopedOrgUnits(deps);
      if (request.method === "POST" && !id) {
        orgUnits.requirePermission("organization-management");
        const input = await body(request);
        if (
          typeof input.parentId !== "string" ||
          !nonEmptyString(input.name) ||
          !nonEmptyString(input.kind)
        )
          return json({ error: "Invalid request" }, 400);
        const parent = await orgUnits.findById(input.parentId);
        if (!parent) throw new NotFoundError();
        const unit = {
          id: `OU-${crypto.randomUUID()}`,
          tenantId: parent.tenantId,
          parentId: parent.id,
          name: input.name,
          kind: input.kind,
        };
        await orgUnits.create(unit);
        await deps.actions.append("organization", unit.id, null, unit);
        return json(unit, 201);
      }
      if (request.method === "PATCH" && parts[3] === "parent") {
        orgUnits.requirePermission("organization-management");
        const input = await body(request);
        if (typeof input.parentId !== "string")
          return json({ error: "Invalid request" }, 400);
        const unit = await orgUnits.findById(id);
        if (!unit) throw new NotFoundError();
        const parent = await orgUnits.findById(input.parentId);
        if (!parent) throw new NotFoundError();
        if (
          descendantIds(await orgUnits.listAll(), [unit.id]).includes(parent.id)
        )
          throw new ConflictError("組織の循環は許可されません");
        await orgUnits.move(unit.id, parent.id);
        await deps.actions.append("organization", unit.id, { parentId: unit.parentId }, { parentId: parent.id });
        return json({ ...unit, parentId: parent.id });
      }
      if (request.method === "PATCH" && id && !parts[3]) {
        orgUnits.requirePermission("organization-management");
        const input = await body(request);
        if (!nonEmptyString(input.name) || !nonEmptyString(input.kind))
          return json({ error: "名前と種類は必須です" }, 400);
        const unit = await orgUnits.findById(id);
        if (!unit) throw new NotFoundError();
        const updated = { ...unit, name: input.name, kind: input.kind };
        await orgUnits.update(updated);
        await deps.actions.append("organization", id, unit, updated);
        return json(updated);
      }
      if (request.method === "DELETE" && id && !parts[3]) {
        orgUnits.requirePermission("organization-management");
        const unit = await orgUnits.findById(id);
        if (!unit) throw new NotFoundError();
        if (
          (await orgUnits.hasChildren(id)) ||
          (await orgUnits.hasMemberships(id))
        )
          throw new ConflictError("子または所属がある組織は削除できません");
        await orgUnits.remove(id);
        await deps.actions.append("organization", id, unit, null);
        return new Response(null, { status: 204 });
      }
      if (request.method === "PUT" && parts[3] === "settings" && parts[4]) {
        orgUnits.requirePermission("organization-management");
        const input = await body(request);
        if (!nonEmptyString(input.value))
          return json({ error: "値は必須です" }, 400);
        const unit = await orgUnits.findById(id);
        if (!unit) throw new NotFoundError();
        await orgUnits.setSetting(id, parts[4], input.value);
        return json({ orgUnitId: id, key: parts[4], value: input.value });
      }
    }
    if (
      request.method === "PUT" &&
      resource === "stores" &&
      parts[3] === "org-unit" &&
      id
    ) {
      scopedOrgUnits(deps).requirePermission("organization-management");
      const input = await body(request);
      if (!nonEmptyString(input.orgUnitId))
        return json({ error: "Invalid request" }, 400);
      if (!(await deps.stores.get(id))) throw new NotFoundError();
      if (!(await deps.orgUnits.findById(input.orgUnitId)))
        throw new NotFoundError();
      await deps.stores.setOrgUnit(id, input.orgUnitId);
      return json({ storeId: id, orgUnitId: input.orgUnitId });
    }
    if (request.method === "GET" && resource === "stores" && parts[3] === "products" && parts[5] === "stock") {
      const value = await getStoreProductStock(deps, { storeId: id, productId: parts[4]!, asOf: asOf ?? new Date().toISOString().slice(0, 10), atTimePoint: Boolean(asOf) });
      return value ? json(value) : json({ error: "Not found" }, 404);
    }

    if (request.method === "GET" && resource === "stores") {
      if (asOf) {
        const read = await asOfRead();
        const demandSales = salesWithinWindow(read!.sales, asOf);
        const stores = id ? [await deps.stores.get(id)] : await deps.stores.list();
        const products = await deps.products.listBase();
        const result = stores.filter((store): store is NonNullable<typeof store> => Boolean(store)).map((store) => ({
          ...store,
          departmentDetails: store.departmentDetails?.map((detail) => {
            const productIds = products.filter((product) => product.department === detail.name || product.department === detail.key).map((product) => product.id);
            const onHand = read!.stocks.filter((stock) => stock.storeId === store.id && productIds.includes(stock.productId)).reduce((sum, stock) => sum + stock.onHand, 0);
            const sold = demandSales.filter((sale) => sale.storeId === store.id && productIds.includes(sale.productId)).reduce((sum, sale) => sum + sale.quantity, 0);
            return { ...detail, newStockDays: soldUnitsStockDays(onHand, sold) };
          }),
        }));
        return id && !result[0] ? json({ error: "Not found" }, 404) : json(id ? result[0] : result);
      }
      if (u.searchParams.get("scope") === "organization") {
        scopedOrgUnits(deps).requirePermission("organization-management");
        const value = await (deps.stores as OrganizationStoreDeps).listForOrganization();
        return json(value);
      }
      const value = id ? await deps.stores.get(id) : await deps.stores.list();
      return id && value === undefined
        ? json({ error: "Not found" }, 404)
        : json(value);
    }

    if (request.method === "GET" && resource === "products" && parts[3] === "net-trend") {
      if (asOf) {
        const value = "getNetTrend" in deps.products
          ? await (deps.products as Deps["products"] & { getNetTrend(id: string): Promise<unknown> }).getNetTrend(id)
          : await getProductNetTrend({ products: deps.products.getNetTrendProduct ? { get: deps.products.getNetTrendProduct } : deps.products, netTrend: netTrendRepositoryAt(deps.netTrend!, asOf), pageviews: deps.pageviews!, bluesky: deps.bluesky!, now: () => new Date(`${asOf}T00:00:00Z`) }, id);
        return value === undefined ? json({ error: "Not found" }, 404) : json(value);
      }
      const value = "getNetTrend" in deps.products
        ? await (deps.products as Deps["products"] & { getNetTrend(id: string): Promise<unknown> }).getNetTrend(id)
        : deps.products.getNetTrendProduct
          ? await getProductNetTrend({ products: { get: deps.products.getNetTrendProduct }, netTrend: deps.netTrend!, pageviews: deps.pageviews!, bluesky: deps.bluesky!, now: () => new Date() }, id)
        : await getProductNetTrend({ products: deps.products, netTrend: deps.netTrend!, pageviews: deps.pageviews!, bluesky: deps.bluesky!, now: () => new Date() }, id);
      return value === undefined ? json({ error: "Not found" }, 404) : json(value);
    }
    if (request.method === "GET" && resource === "products" && parts[3] === "demand-forecast") {
      if (!demandForecastEnabled) return json({ error: "Not found" }, 404);
      const product = await deps.products.get(id);
      if (!product) return json({ error: "Not found" }, 404);
      return json(await getProductDemandForecast(deps, id, asOf ?? new Date().toISOString().slice(0, 10)));
    }
    if (request.method === "PUT" && resource === "products" && parts[3] === "net-trend-term") {
      const input = await body(request);
      if (input.term !== null && typeof input.term !== "string") return json({ error: "検索語は文字列またはnullで指定してください" }, 400);
      const normalized = typeof input.term === "string" ? input.term.trim() : null;
      const term = normalized === "" ? null : normalized;
      if (term !== null && term.length > 100) return json({ error: "検索語は100文字以内で指定してください" }, 400);
      const value = await (deps.products as Deps["products"] & { updateNetTrendTerm(id: string, term: string | null): Promise<unknown> }).updateNetTrendTerm(id, term);
      return value === undefined ? json({ error: "Not found" }, 404) : json(value);
    }

    if (request.method === "GET" && resource === "products") {
      if (asOf) {
        const read = await asOfRead();
        const storeId = u.searchParams.get("storeId") ?? undefined;
        const value = id ? await deps.products.get(id) : await deps.products.listBase();
        const allRows: Product[] = id ? (value ? [value as Product] : []) : value as Product[];
        const storeProductIds = storeId ? new Set(read!.stocks.filter((stock) => stock.storeId === storeId).map((stock) => stock.productId)) : undefined;
        const productRows = storeProductIds ? allRows.filter((product) => storeProductIds.has(product.id)) : allRows;
        const plans = demandForecastEnabled
          ? await planByProduct((await datedAlertDeps()).deps, asOf, undefined, demandForecastEnabled)
          : await planByProduct(deps, asOf, { products: productRows, stocks: read!.stocks, demand: demandRowsOf(salesWithinWindow(read!.sales, asOf), asOf), sales: read!.sales, history: orderHistoryAsOf(await deps.orderHistory.list(), asOf), stockoutDays: read!.stockoutDays, stockCounts: [] }, demandForecastEnabled);
        const costByProduct = new Map(
          (await deps.purchaseCosts.list()).filter((cost) => cost.arrivedOn <= asOf).map((cost) => [cost.productId, cost.unitCost]),
        );
        const products = productsAsOf(productRows, read!.stocks, read!.sales, asOf, read!.allSales, read!.latestIngestedSoldOn, demandForecastEnabled ? read!.googleTrendRows : [], demandForecastEnabled ? read!.categoryTerms : [], demandForecastEnabled, demandForecastEnabled ? read!.stockoutDays : []).map((product) => ({
          ...product,
          ...plans.get(product.id),
          unitCost: costByProduct.get(product.id) ?? null,
        }));
        return id && !products[0] ? json({ error: "Not found" }, 404) : json(id ? products[0] : products);
      }
      await rebuildPurchaseCostsFromImports(deps, new Date().toISOString());
      const costByProduct = new Map(
        (await deps.purchaseCosts.list()).map((cost) => [cost.productId, cost.unitCost]),
      );
      const value = id
        ? await deps.products.get(id)
        : await deps.products.list(u.searchParams.get("storeId") ?? undefined);
      const today = new Date().toISOString().slice(0, 10);
      const plans = demandForecastEnabled
        ? await planByProduct(deps, today, undefined, demandForecastEnabled)
        : id
        ? await planByProduct(deps, today, {
            products: value === undefined ? [] : [value as Product],
            stocks: [],
            demand: demandRowsOf(await deps.sales.listMonthlyTotals(undefined, id), today),
            sales: await deps.sales.listMonthlyTotals(undefined, id),
            history: [],
            stockoutDays: [], stockCounts: [],
          }, demandForecastEnabled)
        : await (async () => {
            const [stocks, sales, history] = await Promise.all([
              deps.stock.list(),
              deps.sales.listMonthlyTotals(),
              deps.orderHistory.list(),
            ]);
            return planByProduct(deps, today, {
              products: value as Product[],
              stocks,
              demand: demandRowsOf(sales, today),
              sales,
              history,
            stockoutDays: [], stockCounts: [],
            }, demandForecastEnabled);
          })();
        const withPlan = (product: Product) => {
        const merged = {
          ...product,
          ...plans.get(product.id),
          unitCost: costByProduct.get(product.id) ?? null,
        };
        return demandForecastEnabled ? merged : withoutDemandForecastFields(merged);
      };
      if (id)
        return value === undefined
          ? json({ error: "Not found" }, 404)
          : json(withPlan(value as Product));
      return json((value as Product[]).map(withPlan));
    }
    if (request.method === "GET" && resource === "dashboard") {
      if (asOf) {
        const read = await asOfRead();
        const datedDeps = {
          ...deps,
          stock: { ...deps.stock, list: async () => read!.stocks },
          sales: { ...deps.sales, list: async () => read!.sales, listMonthlyTotals: async () => read!.monthlySales() },
          alerts: { ...deps.alerts, list: async (storeId?: string) => (await deps.alerts.list(storeId)).map((alert) => ({ ...alert, status: "未対応" as const })), save: async () => {}, delete: async () => {}, deleteMany: async () => {}, applyDerivedChanges: async () => {} },
          purchaseCosts: { ...deps.purchaseCosts, list: async () => (await deps.purchaseCosts.list()).filter((cost) => cost.arrivedOn <= asOf) },
        } as Deps;
        return json(await dashboardForAccess(datedDeps, new Date(`${asOf}T00:00:00Z`), demandForecastEnabled));
      }
      return json(await dashboardForAccess(deps, new Date(), demandForecastEnabled));
    }
    if (request.method === "GET" && resource === "inventory") {
      if (asOf) {
        const read = await asOfRead();
        const filteredDeps = {
          ...deps,
          stock: { ...deps.stock, list: async () => read!.stocks },
          sales: { ...deps.sales, list: async () => read!.sales, listMonthlyTotals: async () => read!.monthlySales() },
          purchaseCosts: { ...deps.purchaseCosts, list: async () => (await deps.purchaseCosts.list()).filter((cost) => cost.arrivedOn <= asOf) },
        } as Deps;
        return json(await inventoryRowsForAccess(filteredDeps, asOf, demandForecastEnabled));
      }
      await rebuildPurchaseCostsFromImports(deps, new Date().toISOString());
      return json(
        await inventoryRowsForAccess(deps, new Date().toISOString().slice(0, 10), demandForecastEnabled),
      );
    }
    if (request.method === "GET" && resource === "alerts" && id === "summary") {
      if (asOf) {
        const read = await asOfRead();
        const products = await deps.products.listBase();
        const summaryStoreId = u.searchParams.get("storeId");
        const costedProductIds = new Set((await deps.purchaseCosts.list()).filter((cost) => cost.arrivedOn <= asOf).map((cost) => cost.productId));
        const stockoutRate = stockoutRateForSummary({ sales: read!.sales, stocks: read!.stocks, history: await deps.stockHistory.listSince(firstDateForStockoutSummary(asOf)), endDate: asOf, storeId: summaryStoreId ?? undefined });
        return json({
          ...allProductsRates(products, read!.stocks.filter((stock) => !summaryStoreId || stock.storeId === summaryStoreId), read!.monthlySales(summaryStoreId ?? undefined), demandForecastEnabled),
          productsWithoutCostCount: products.filter((product) => !costedProductIds.has(product.id)).length,
          ...(stockoutRate === null ? {} : { stockoutRate }),
        });
      }
      const [products, stocks, sales, monthlySales, costs] = await Promise.all([
        deps.products.listBase(),
        deps.stock.list(),
        deps.sales.list(),
        deps.sales.listMonthlyTotals(),
        deps.purchaseCosts.list(),
      ]);
      const summaryStoreId = u.searchParams.get("storeId");
      const costedProductIds = new Set(costs.map((cost) => cost.productId));
      const today = new Date().toISOString().slice(0, 10);
      const stockoutHistory = await deps.stockHistory.listSince(firstDateForStockoutSummary(today));
      return json({
        ...allProductsRates(
          products,
          summaryStoreId
            ? stocks.filter((stock) => stock.storeId === summaryStoreId)
            : stocks,
          summaryStoreId
            ? monthlySales.filter((sale) => sale.storeId === summaryStoreId)
            : monthlySales,
          demandForecastEnabled,
        ),
        productsWithoutCostCount: products.filter(
          (product) => !costedProductIds.has(product.id),
        ).length,
        stockoutRate: stockoutRateForSummary({ sales, stocks, history: stockoutHistory, endDate: today, storeId: summaryStoreId ?? undefined }),
      });
    }
    if (
      request.method === "PATCH" &&
      resource === "products" &&
      parts[3] === "price"
    ) {
      const b = await body(request),
        price = b.price;
      if (
        typeof price !== "number" ||
        !Number.isInteger(price) ||
        price < 1 ||
        price > 10000000
      )
        return json(
          { error: "売価は1以上10000000以下の整数で入力してください" },
          400,
        );
      const p = await deps.products.updatePrice(id, price);
      if (!p) return json({ error: "Not found" }, 404);
      await deps.actions.append("product", id, null, p);
      return json(p);
    }
    if (request.method === "GET" && resource === "alerts") {
      if (asOf) {
        await rebuildPurchaseCostsFromImports(deps, new Date().toISOString());
        const dated = await datedAlertDeps();
        const stockCounts = (await deps.stockCounts.list()).filter((count) => count.countedOn <= asOf);
        const stockoutDays = (await deps.stockHistory.listStockoutDays()).filter((row) => row.date <= asOf);
        const filteredDeps = { ...dated.deps, alerts: { ...deps.alerts, list: async (storeId?: string) => (await deps.alerts.list(storeId)).map((alert) => ({ ...alert, status: "未対応" as const })), save: async () => {}, delete: async () => {}, deleteMany: async () => {}, applyDerivedChanges: async () => {} } } as Deps;
        filteredDeps.stockHistory = { ...deps.stockHistory, listStockoutDays: async () => stockoutDays };
        filteredDeps.stockCounts = { ...deps.stockCounts, list: async (storeId?: string) => stockCounts.filter((count) => !storeId || count.storeId === storeId) };
        const computed = await recomputeAlerts(filteredDeps, new Date(`${asOf}T00:00:00Z`), demandForecastEnabled);
        return json((await listAlerts(filteredDeps, u.searchParams.get("storeId") ?? undefined, computed, demandForecastEnabled)).map((alert) => ({ ...alert, status: "未対応" as const })));
      }
      const [, read] = await Promise.all([
        rebuildPurchaseCostsFromImports(deps, new Date().toISOString()),
        recomputeAlerts(deps, now(), demandForecastEnabled),
      ]);
      return json(
        await listAlerts(
          deps,
          u.searchParams.get("storeId") ?? undefined,
          read,
          demandForecastEnabled,
        ),
      );
    }
    if (request.method === "PATCH" && resource === "alerts") {
      const b = await body(request);
      if (!validAlertStatus(String(b.status)))
        return json({ error: "Invalid status" }, 400);
      const a = await setAlertStatus(
        deps,
        id,
        String(b.status) as import("../../domain/types").AlertStatus,
      );
      return a ? json(a) : json({ error: "Not found" }, 404);
    }
    if (
      request.method === "POST" &&
      resource === "alerts" &&
      parts[3] === "order"
    ) {
      const computationDate = asOf ?? now().toISOString().slice(0, 10);
      const { deps: orderDeps } = await datedAlertDeps();
      return json(await createOrderFromAlert(orderDeps, id, computationDate, demandForecastEnabled));
    }
    if (request.method === "GET" && resource === "orders") {
      if (!asOf) return json(id ? await deps.orders.get(id) : await deps.orders.list());
      const orders = id ? (await deps.orders.get(id) ? [await deps.orders.get(id)] : []) : await deps.orders.list();
      const rebuilt = (await Promise.all(orders.map(async (order) => {
        if (!order) return null;
        const logs = await deps.actions.listByTarget("order", order.id);
        return recordsAsOf([order], () => logs, (row) => row.createdAt, asOf)[0] ?? null;
      }))).filter((order): order is NonNullable<typeof order> => Boolean(order));
      return json(rebuilt);
    }
    if (
      request.method === "POST" &&
      resource === "orders" &&
      parts[3] === "transition"
    ) {
      const b = await body(request),
        o = await deps.orders.get(id);
      if (!o) return json({ error: "Not found" }, 404);
      if (String(b.to) === o.status) return json(o);
      if (!validOrderTransition(o.status, String(b.to) as never))
        return json({ error: "Invalid status transition" }, 409);
      const after = {
        ...o,
        status: String(b.to) as import("../../domain/types").OrderStatus,
      };
      await deps.orders.update(after);
      await deps.actions.append("order", id, o, after);
      return json(after);
    }
    if (
      request.method === "POST" &&
      resource === "imports" &&
      parts[2] === "preview"
    ) {
      const b = await body(request);
      const parsed = csvRows(String(b.csv));
      return json({ headers: parsed.headers, rows: parsed.rows.slice(0, 5) });
    }
    if (request.method === "POST" && resource === "imports") {
      const b = await body(request),
        rawCsv = String(b.csv);
      if (String(b.kind) === "stocktake") {
        const parsed = csvRows(rawCsv), map = b.mapping as Record<string, number | string>, headers = parsed.headers;
        const index = (value: unknown) => typeof value === "number" ? value : headers.indexOf(String(value));
        const products = await deps.products.list();
        const productsByJan = new Map(products.map((product) => [String(product.jan).trim(), product]));
        const stores = await deps.stores.codesForImport();
        const storesByCode = new Map(stores.flatMap((store) => [[store.id, store.id], ...(store.code ? [[store.code, store.id] as [string, string]] : [])]));
        const appliedStocktakeKeys = new Set((await deps.stockCounts.list()).map((count) => `${count.storeId}\u0000${count.productId}\u0000${count.countedOn}\u0000${count.countedQuantity}`));
                let inserted = 0, duplicates = 0; const rejected: {line:number;reason:string}[] = [];
        for (let rowIndex = 0; rowIndex < parsed.rows.length; rowIndex++) {
          const row = parsed.rows[rowIndex], jan = String(row[index(map.jan)] ?? "").trim(), storeValue = String(row[index(map.store)] ?? "").trim(), quantityValue = row[index(map.countedQuantity)], countedOn = realDateOrNull(row[index(map.countedOn)]), quantity = Number(quantityValue), product = productsByJan.get(jan), storeId = storesByCode.get(storeValue);
          let reason: string | null = !jan ? "JANがありません" : !product ? "商品が未登録です" : !storeId ? "店舗が未登録です" : !/^\d+$/.test(String(quantityValue)) ? "実在庫数が不正です" : !countedOn ? "棚卸日が不正です" : null;
          const sourceKey = !reason && product && storeId && countedOn ? `${storeId}\u0000${product.id}\u0000${countedOn}\u0000${quantity}` : null;
          if (!reason && product && storeId && countedOn && sourceKey) try {
            const duplicate = appliedStocktakeKeys.has(sourceKey);
            if (!duplicate || (await deps.stock.list(storeId, product.id))[0]?.onHand !== quantity)
              await deps.stockCounts.apply({ storeId, productId: product.id, countedOn, countedQuantity: quantity });
            appliedStocktakeKeys.add(sourceKey);
            if (duplicate) duplicates++;
            else inserted++;
          } catch (error) { if (error instanceof ForbiddenError) reason = "担当範囲外です"; else throw error; }
          if (reason) rejected.push({ line: rowIndex + 2, reason });
        }
        await deps.imports.record("stocktake", rawCsv, inserted, rejected.length); await recomputeAlerts(deps, new Date(), demandForecastEnabled); return json({ inserted, duplicates, rejected });
      }
      const purchaseKind = importPurchaseEnabled && String(b.kind) === "purchase";
      if (purchaseKind || (String(b.kind) !== "stock" && detectImportFormat(parseCsvRecords(rawCsv)))) {
        const result = await importSalesAndPurchases(deps, new TextEncoder().encode(rawCsv), new Date().toISOString(), purchaseKind ? purchaseImportFormats : undefined, demandForecastEnabled);
        await recomputeAlerts(deps, new Date(), demandForecastEnabled);
        return json(result);
      }
      if (String(b.kind) === "sales") {
        const parsed = csvRows(String(b.csv)), map = b.mapping as Record<string, number | string>, headers = parsed.headers;
        const index = (x: unknown) => typeof x === "number" ? x : headers.indexOf(String(x));
        const products = await deps.products.list();
        const productsByJan = new Map<unknown, (typeof products)[number]>();
        for (const product of products) {
          if (!productsByJan.has(product.jan)) productsByJan.set(product.jan, product);
        }
        let inserted = 0, duplicates = 0;
        const rejected: unknown[] = [];
        for (let i = 0; i < parsed.rows.length; i++) {
          const row = parsed.rows[i];
          const jan = row[index(map.jan)], store = row[index(map.store)], date = normalizeImportDate(row[index(map.date)]), quantityValue = row[index(map.quantity)];
          const quantity = Number(quantityValue), p = productsByJan.get(jan);
          const quantityIsEmpty = String(quantityValue ?? "").trim() === "";
          const invalidDate = date !== "" && realDateOrNull(date) === null;
          if (!p || !jan || !store || !date || Number.isNaN(quantity) || quantityIsEmpty || invalidDate) {
            rejected.push({
              line: i + 2,
              reason: !jan ? "JANがありません" : invalidDate ? "日付が正しくありません" : quantityIsEmpty ? "数量が空です" : Number.isNaN(quantity) ? "数量が数値ではありません" : "必須列または商品が不正です",
            });
            continue;
          }
          try {
            const duplicate = (await deps.sales.list(store, p.id)).some((sale) => sale.soldOn === date && sale.quantity === quantity);
            if (duplicate) {
              duplicates++;
              continue;
            }
            await deps.sales.upsert({ storeId: store, productId: p.id, soldOn: date, quantity, amount: null });
          } catch (e) {
            if (!(e instanceof ForbiddenError)) throw e;
            rejected.push({ line: i + 2, reason: await importStoreRejectionReason(deps, store) });
            continue;
          }
          inserted++;
        }
        await deps.imports.record("sales", String(b.csv), inserted, rejected.length);
        await recomputeAlerts(deps, new Date(), demandForecastEnabled);
        return json({ inserted, duplicates, rejected });
      }
      const
        parsed = csvRows(String(b.csv)),
        map = b.mapping as Record<string, number | string>,
        headers = parsed.headers;
      const index = (x: unknown) =>
        typeof x === "number" ? x : headers.indexOf(String(x));
      const products = await deps.products.list();
      const productsByJan = new Map<unknown, (typeof products)[number]>();
      for (const product of products) {
        if (!productsByJan.has(product.jan))
          productsByJan.set(product.jan, product);
      }
      let inserted = 0;
      let duplicates = 0;
      const rejected: unknown[] = [];
      const dateMapped = map.date !== undefined && map.date !== "";
      const importedDay = japanDateOf(now());
      for (let i = 0; i < parsed.rows.length; i++) {
        const row = parsed.rows[i];
        const jan = row[index(map.jan)],
          store = row[index(map.store)],
          date = dateMapped ? normalizeImportDate(row[index(map.date)]) : String(b.kind) === "stock" ? importedDay : "",
          invalidDate = date !== "" && realDateOrNull(date) === null,
          quantityValue = row[index(map.quantity)],
          onHandValue = row[index(map.onHand)];
        const quantity = Number(quantityValue),
          onHand = Number(onHandValue);
        const p = productsByJan.get(jan);
        if (
          !p ||
          !jan ||
          !store ||
          !date ||
          invalidDate ||
          (String(b.kind) === "sales" && Number.isNaN(quantity)) ||
          (String(b.kind) !== "sales" && (!onHandValue || Number.isNaN(onHand)))
        ) {
          rejected.push({
            line: i + 2,
            reason: !jan
              ? "JANがありません"
              : invalidDate
                ? "日付が正しくありません"
              : String(b.kind) !== "sales" && !onHandValue
                ? "在庫数が空です"
                : Number.isNaN(quantity)
                  ? "数量が数値ではありません"
                  : "必須列または商品が不正です",
          });
          continue;
        }
        try {
          if (String(b.kind) === "sales")
            await deps.sales.upsert({
              storeId: store,
              productId: p.id,
              soldOn: date,
              quantity,
              amount: null,
            });
          else {
            const existing = (await deps.stock.list(store, p.id))[0];
            const transitValue = row[index(map.inTransit)],
              orderValue = row[index(map.onOrder)];
            const stock = {
              storeId: store,
              productId: p.id,
              onHand,
              inTransit:
                transitValue == null || transitValue === ""
                  ? (existing?.inTransit ?? 0)
                  : Number(transitValue),
              onOrder:
                orderValue == null || orderValue === ""
                  ? (existing?.onOrder ?? 0)
                  : Number(orderValue),
              asOf: date,
            };
            const recorded = await deps.stockImportLines?.find(store, p.id, date);
            const identical = recorded != null && recorded.onHand === stock.onHand && (recorded.backfilled || (recorded.inTransit === stock.inTransit && recorded.onOrder === stock.onOrder));
            const matchesCurrentSnapshot = existing?.asOf === date && existing.onHand === stock.onHand && existing.inTransit === stock.inTransit && existing.onOrder === stock.onOrder;
            const duplicate = identical && existing !== undefined && (date < existing.asOf || matchesCurrentSnapshot);
            if (duplicate) {
              duplicates++;
              continue;
            }
            await deps.stock.upsert(stock);
          }
        } catch (e) {
          if (!(e instanceof ForbiddenError)) throw e;
          rejected.push({
            line: i + 2,
            reason: await importStoreRejectionReason(deps, store),
          });
          continue;
        }
        inserted++;
      }
      await deps.imports.record(
        String(b.kind),
        String(b.csv),
        inserted,
        rejected.length,
      );
      await recomputeAlerts(deps, new Date(), demandForecastEnabled);
      return json({ inserted, duplicates, rejected });
    }
    if (request.method === "GET" && resource === "vouchers" && !parts[3]) {
      if (!asOf) return json(id ? await deps.vouchers.get(id) : await deps.vouchers.list());
      const vouchers = id ? (await deps.vouchers.get(id) ? [await deps.vouchers.get(id)] : []) : await deps.vouchers.list();
      const dated = vouchers.flatMap((voucher) => voucher && voucher.date.slice(0, 10) <= asOf ? [voucher] : []);
      return json(await Promise.all(dated.map(async (voucher) => {
        const logs = await deps.actions.listByTarget("voucher", voucher.id);
        return recordsAsOf([voucher], () => logs, (row) => row.date, asOf)[0];
      })));
    }
    if (
      request.method === "POST" &&
      resource === "vouchers" &&
      parts[3] === "file"
    ) {
      const contentLength = Number(request.headers.get("content-length"));
      if (Number.isFinite(contentLength) && contentLength > 1024 * 1024)
        return json({ error: "File too large" }, 413);
      const data = await request.arrayBuffer();
      if (data.byteLength > 1024 * 1024)
        return json({ error: "File too large" }, 413);
      if (
        !["image/png", "image/jpeg", "application/pdf"].includes(
          request.headers.get("content-type") ?? "",
        )
      )
        return json({ error: "Unsupported file type" }, 400);
      await deps.vouchers.saveFile(
        id,
        request.headers.get("content-type")!,
        data,
      );
      return json({ ok: true });
    }
    if (
      request.method === "GET" &&
      resource === "vouchers" &&
      parts[3] === "file"
    ) {
      const f = await deps.vouchers.getFile(id);
      return f
        ? new Response(f.body, { headers: { "content-type": f.mime } })
        : json({ error: "Not found" }, 404);
    }
    if (request.method === "POST" && resource === "vouchers" && !parts[3]) {
      const v = await createVoucher(deps, (await body(request)) as never);
      return json(v, 201);
    }
    if (
      request.method === "PATCH" &&
      resource === "vouchers" &&
      parts[3] === "match"
    ) {
      const v = await deps.vouchers.get(id);
      if (!v) return json({ error: "Not found" }, 404);
      const after = { ...v, orderId: String((await body(request)).orderId) };
      await deps.vouchers.update(after);
      await deps.actions.append("voucher", id, v, after);
      return json(after);
    }
    if (
      request.method === "POST" &&
      resource === "vouchers" &&
      parts[3] === "confirm"
    ) {
      const v = await deps.vouchers.get(id);
      if (!v) return json({ error: "Not found" }, 404);
      const after = { ...v, status: "確定" as const };
      await deps.vouchers.update(after);
      await deps.actions.append("voucher", id, v, after);
      return json(after);
    }
    if (request.method === "GET" && resource === "actions")
      return json(
        await deps.actions.list(Number(u.searchParams.get("limit") ?? 50)),
      );
    return json({ error: "Not found" }, 404);
  } catch (error) {
    if (error instanceof ForbiddenError)
      return json({ error: "権限がありません" }, 403);
    if (error instanceof ConflictError)
      return json({ error: error.message }, 409);
    if (error instanceof NotFoundError)
      return json({ error: "Not found" }, 404);
    if (
      error instanceof Error &&
      error.message === "テナントを選択してください"
    )
      return json({ error: error.message }, 400);
    return json(
      {
        error:
          error instanceof Error
            ? error.message
            : "リクエストを処理できませんでした",
      },
      400,
    );
  }
}
