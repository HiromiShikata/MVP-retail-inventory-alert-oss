import type { Deps, StoreWithOrgUnit } from "../../usecases/ports";
import type { AccessContext } from "../../usecases/accessContext";
import type {
  Product,
  Stock,
  Sale,
  Alert,
  Order,
  Voucher,
  Store,
} from "../../domain/types";
import { ForbiddenError, NotFoundError } from "../../domain/errors";
import { hasPermission } from "../../domain/permissions";
import { nodeForStoreProduct } from "../../domain/placement";
import { departmentKeyFromLabel } from "../../../domain/entities";
import { getProductNetTrend } from "../../usecases/getNetTrend";
import type { StockDay, StockoutDay, StockCount } from "../../domain/stockHistory";
export const allowed = (access: AccessContext, node: string | null) =>
  ["owner", "super-admin"].includes(access.user.roleId) || (node !== null && access.visibleNodeIds.has(node));
export const requirePermission = (
  access: AccessContext,
  permission: Parameters<typeof hasPermission>[1],
) => {
  if (!hasPermission(access.permissions, permission))
    throw new ForbiddenError();
};
export function scopeDeps(deps: Deps, access: AccessContext): Deps;
export function scopeDeps(deps: Deps, access: AccessContext, saasEnabled?: boolean): Deps;
export function scopeDeps(
  deps: Deps,
  access: Omit<AccessContext, "permissions"> & { permissions: readonly string[] },
): Deps;
export function scopeDeps(
  deps: Deps,
  rawAccess: AccessContext | (Omit<AccessContext, "permissions"> & { permissions: readonly string[] }),
  saasEnabled = true,
): Deps {
  const access = rawAccess as AccessContext;
  const productCache = new Map<string, Promise<Product | undefined>>();
  let allStockRows: Promise<Stock[]> | undefined;
  const getAllStockRows = () => (allStockRows ??= deps.stock.list());
  let baseProducts: Promise<Product[]> | undefined;
  let visibleStoreIdsCache: Promise<string[]> | undefined;
  let allProducts: Promise<Product[]> | undefined;
  const salesCache = new Map<string, Promise<Sale[]>>();
  const visibleStoreIds = () =>
    (visibleStoreIdsCache ??= Promise.resolve(
      [
        ...new Set([
          ...((access.placement?.storeNodeIds.keys() ??
            []) as Iterable<string>),
          ...((access.placement?.departmentNodeIds.keys() ??
            []) as Iterable<string>),
        ]),
      ].filter(storeVisible),
    ));
  const getBaseProduct = (productId: string) => {
    const cached = productCache.get(productId);
    if (cached) return cached;
    const product = (baseProducts ??= deps.products.listBase()).then(
      (products) => products.find((product) => product.id === productId),
    );
    productCache.set(productId, product);
    return product;
  };
  const getProduct = (productId: string) => {
    return visibleStoreIds().then((ids) => deps.products.get(productId, ids));
  };
  const storeVisible = (storeId: string) =>
    allowed(access, access.placement?.storeNodeIds.get(storeId) ?? null) ||
    [
      ...(access.placement?.departmentNodeIds.get(storeId)?.values() ?? []),
    ].some((node) => allowed(access, node));
  let amountProductIds: Promise<Set<string>> | undefined;
  const getAmountProductIds = () =>
    (amountProductIds ??= (async () => {
      if (!deps.salesAmounts) return new Set<string>();
      const rows = await deps.salesAmounts.listMonthly();
      const visible = await filterVisible(rows, (row) => `${row.storeId}\u0000${row.productId}`, saleVisible);
      return new Set(visible.map((row) => row.productId));
    })());
  const productVisible = async (product: Product) =>
    (await getAmountProductIds()).has(product.id) ||
    (await getAllStockRows()).some(
      (row) =>
        row.productId === product.id &&
        allowed(
          access,
          nodeForStoreProduct(
            access.placement ?? {
              storeNodeIds: new Map(),
              departmentNodeIds: new Map(),
            },
            row.storeId,
            product.department,
          ),
        ),
    );
  const stockVisible = async (row: Stock) => {
    const product = await getBaseProduct(row.productId);
    return (
      product !== undefined &&
      allowed(
        access,
        nodeForStoreProduct(access.placement!, row.storeId, product.department),
      )
    );
  };
  const saleVisible = async (row: Pick<Sale, "storeId" | "productId">) => {
    const product = await getBaseProduct(row.productId);
    return (
      product !== undefined &&
      allowed(
        access,
        nodeForStoreProduct(access.placement!, row.storeId, product.department),
      )
    );
  };
  const alertVisible = async (row: Alert) => {
    const product = await getBaseProduct(row.productId);
    return (
      product !== undefined &&
      allowed(
        access,
        nodeForStoreProduct(access.placement!, row.storeId, product.department),
      )
    );
  };
  const filterVisible = async <T>(
    rows: T[],
    keyOf: (row: T) => string,
    isVisible: (row: T) => Promise<boolean>,
  ): Promise<T[]> => {
    const visibility = new Map<string, boolean>();
    const result: T[] = [];
    for (const row of rows) {
      const key = keyOf(row);
      let visible = visibility.get(key);
      if (visible === undefined) {
        visible = await isVisible(row);
        visibility.set(key, visible);
      }
      if (visible) result.push(row);
    }
    return result.length === rows.length ? rows : result;
  };
  const storeNodeVisible = (storeId: string) =>
    allowed(access, access.placement?.storeNodeIds.get(storeId) ?? null);
  // An order is shown only when every line is visible: a user who sees part of an order must not receive the whole of it.
  const orderVisible = async (order: Order) =>
    order.lines.length === 0
      ? storeNodeVisible(order.storeId)
      : (
          await Promise.all(
            order.lines.map(async (line) => {
              const product = await getBaseProduct(line.productId);
              return Boolean(
                product &&
                  allowed(
                    access,
                    nodeForStoreProduct(
                      access.placement!,
                      order.storeId,
                      product.department,
                    ),
                  ),
              );
            }),
          )
        ).every(Boolean);
  // A voucher linked to an order follows that order; a store voucher has no department, so it needs the store node itself.
  const voucherVisible = async (
    voucher: Voucher,
    getOrder: (id: string) => Promise<Order | undefined> = deps.orders.get,
  ) =>
    voucher.orderId
      ? (async () => {
          const resolvedOrder = await getOrder(voucher.orderId!);
          return resolvedOrder ? orderVisible(resolvedOrder) : false;
        })()
      : voucher.storeId
        ? storeNodeVisible(voucher.storeId)
        : false;
  const getOrForbidden = async <T>(
    get: () => Promise<T | undefined>,
    visible: (value: T) => Promise<boolean>,
  ) => {
    const value = await get();
    if (!value) return undefined;
    if (!(await visible(value))) throw new ForbiddenError();
    return value;
  };
  const scopeStore = async (store: Store) => {
    if (allowed(access, access.placement?.storeNodeIds.get(store.id) ?? null)) {
      const alerts = await deps.alerts.list(store.id);
      return {
        ...store,
        unhandledAlertCount: alerts.filter((alert) => alert.status === "未対応").length,
      };
    }
    const details = store.departmentDetails?.filter((detail) =>
      allowed(access, nodeForStoreProduct(access.placement!, store.id, detail.key)),
    );
    const departments = details
      ? details.map((detail) => detail.name)
      : store.departments.filter((department) =>
          allowed(access, nodeForStoreProduct(access.placement!, store.id, department)),
        );
    const values = details
      ?.flatMap((detail) => [detail.newStockDays, detail.usedStockDays])
      .filter((value): value is number => value !== null)
      .sort((left, right) => left - right);
    const stockDaysMedian = values?.length
      ? Math.round(
          values.length % 2
            ? values[Math.floor(values.length / 2)]
            : (values[values.length / 2 - 1] + values[values.length / 2]) / 2,
        )
      : details
        ? null
        : store.stockDaysMedian;
    const alerts = await deps.alerts.list(store.id);
    const visibleAlerts = await filterVisible(
      alerts,
      (row) => `${row.storeId}\u0000${row.productId}`,
      alertVisible,
    );
    return {
      ...store,
      departments,
      ...(details ? { departmentDetails: details, stockDaysMedian } : {}),
      unhandledAlertCount: visibleAlerts.filter((alert) => alert.status === "未対応").length,
    };
  };
  return {
    ...(deps.salesAmounts ? { salesAmounts: {
      listMonthly: async (storeId?: string, productId?: string) => {
        if (storeId && !storeVisible(storeId)) return [];
        const rows = await deps.salesAmounts!.listMonthly(storeId, productId);
        return filterVisible(rows, (row) => `${row.storeId}\u0000${row.productId}`, saleVisible);
      },
    } } : {}),
    ...(deps.stockMovements ? { stockMovements: {
      list: async (storeId, productId, asOf) => {
        const rows = await deps.stockMovements!.list(storeId && storeVisible(storeId) ? storeId : undefined, productId, asOf);
        return filterVisible(rows, (row) => `${row.storeId}\u0000${row.productId}`, async (row) => {
          const product = await getBaseProduct(row.productId);
          return product !== undefined && allowed(access, nodeForStoreProduct(access.placement!, row.storeId, product.department));
        });
      },
      append: async (movement) => deps.stockMovements!.append(movement),
    } } : {}),
    stores: {
      list: async () =>
        Promise.all(
          (await deps.stores.list())
            .filter((store) => storeVisible(store.id))
            .map(scopeStore),
        ),
      codes: async () =>
        (await deps.stores.codes()).filter((store) => storeVisible(store.id)),
      codesForImport: async () => {
        requirePermission(access, "data-import");
        return deps.stores.codes();
      },
      get: async (id) => {
        const store = await getOrForbidden(
          () => deps.stores.get(id),
          (store) => Promise.resolve(storeVisible(store.id)),
        );
        return store ? scopeStore(store) : undefined;
      },
      listWithOrgUnit: async () => {
        const rows = await (deps.stores.listWithOrgUnit?.() ?? deps.stores.list());
        return Promise.all(
          rows.filter((store) => storeVisible(store.id)).map(scopeStore),
        ) as unknown as Promise<StoreWithOrgUnit[]>;
      },
      create: async (store) => {
        requirePermission(access, "data-import");
        await deps.stores.create(store);
      },
      addDepartments: async (storeId, departments) => {
        requirePermission(access, "data-import");
        await deps.stores.addDepartments(storeId, departments);
      },
      listForOrganization: async () => {
        requirePermission(access, "organization-management");
        const rows = await deps.stores.listWithOrgUnit!();
        return Promise.all(
          rows
            .filter((store) => storeVisible(store.id))
            .map(scopeStore),
        ) as unknown as Promise<StoreWithOrgUnit[]>;
      },
      setOrgUnit: async (storeId, orgUnitId) => {
        requirePermission(access, "organization-management");
        await deps.stores.setOrgUnit(storeId, orgUnitId);
      },
    },
    stockHistory: {
      listSince: async (date: string): Promise<StockDay[]> => filterVisible(await deps.stockHistory.listSince(date), (row) => `${row.storeId}\u0000${row.productId}`, async (row) => { const product = await getBaseProduct(row.productId); return Boolean(product && allowed(access, nodeForStoreProduct(access.placement!, row.storeId, product.department))); }),
      listStockoutDays: async (): Promise<StockoutDay[]> => filterVisible(await deps.stockHistory.listStockoutDays(), (row) => `${row.storeId}\u0000${row.productId}`, async (row) => { const product = await getBaseProduct(row.productId); return Boolean(product && allowed(access, nodeForStoreProduct(access.placement!, row.storeId, product.department))); }),
    },
    stockCounts: {
      list: async (storeId?: string): Promise<StockCount[]> => filterVisible(await deps.stockCounts.list(storeId), (row) => `${row.storeId}\u0000${row.productId}`, async (row) => { const product = await getBaseProduct(row.productId); return Boolean(product && allowed(access, nodeForStoreProduct(access.placement!, row.storeId, product.department))); }),
      apply: async (input) => { requirePermission(access, "data-import"); const product = await getBaseProduct(input.productId); if (!product || !allowed(access, nodeForStoreProduct(access.placement!, input.storeId, product.department))) throw new ForbiddenError(); return deps.stockCounts.apply(input); },
    },
    products: {
      listForImport: async () => {
        requirePermission(access, "data-import");
        return deps.products.listForImport();
      },
      listBase: async () => {
        const rows = await (baseProducts ??= deps.products.listBase());
        return filterVisible(rows, (row) => row.id, productVisible);
      },
      list: async (storeId) => {
        if (storeId && !storeVisible(storeId)) return [];
        const rows = storeId
          ? await deps.products.list(storeId)
          : await (allProducts ??= visibleStoreIds().then((ids) =>
              deps.products.list(undefined, ids),
            ));
        return filterVisible(rows, (row) => row.id, productVisible);
      },
      get: async (id) => getOrForbidden(() => getProduct(id), productVisible),
      updatePrice: async (id, price) => {
        requirePermission(access, "price-change");
        const product = await getOrForbidden(
          () => getProduct(id),
          productVisible,
        );
        if (!product) return undefined;
        return deps.products.updatePrice(id, price);
      },
      fillMissingPrice: async (id, price) => {
        requirePermission(access, "data-import");
        const product = await getOrForbidden(() => getProduct(id), productVisible);
        if (!product || product.price !== 0) return product;
        return deps.products.fillMissingPrice(id, price);
      },

      create: async (product) => {
        requirePermission(access, "data-import");
        return deps.products.create(product);
      },
      updateDepartment: async (id, department) => {
        requirePermission(access, "data-import");
        await deps.products.updateDepartment(id, department);
      },
      getNetTrend: async (id: string) => {
        const product = await getOrForbidden(
          () => getProduct(id),
          productVisible,
        );
        if (!product) return undefined;
        return getProductNetTrend(
          {
            products: { get: async () => product },
            netTrend: deps.netTrend!,
            pageviews: deps.pageviews!,
            bluesky: deps.bluesky!,
            now: () => new Date(),
          },
          id,
        );
      },
      updateNetTrendTerm: async (id: string, term: string | null) => {
        requirePermission(access, "data-import");
        const product = await getOrForbidden(
          () => getProduct(id),
          productVisible,
        );
        if (!product) return undefined;
        return deps.products.updateNetTrendTerm(id, term);
      },
    },
    stock: {
      list: async (storeId, productId) => {
        const rows = await (storeId || productId
          ? deps.stock.list(storeId, productId)
          : getAllStockRows());
        return filterVisible(
          rows,
          (row) => `${row.storeId}\u0000${row.productId}`,
          stockVisible,
        );
      },
      upsert: async (row) => {
        requirePermission(access, "data-import");
        if (!(await stockVisible(row))) throw new ForbiddenError();
        await deps.stock.upsert(row);
        allStockRows = undefined;
      },
    },
    ...(deps.stockImportLines ? { stockImportLines: {
      find: async (storeId: string, productId: string, asOf: string) => {
        if (!(await stockVisible({ storeId, productId, onHand: 0, inTransit: 0, onOrder: 0, asOf }))) return null;
        return deps.stockImportLines!.find(storeId, productId, asOf);
      },
      record: async (line: import("../../usecases/ports").StockImportLine) => {
        requirePermission(access, "data-import");
        if (!(await stockVisible({ ...line }))) throw new ForbiddenError();
        return deps.stockImportLines!.record(line);
      },
    } } : {}),
    sales: {
      list: async (storeId, productId) => {
        const key = `${storeId ?? ""}\u0000${productId ?? ""}`;
        const cached = salesCache.get(key);
        if (cached) return cached;
        const rowsPromise = deps.sales
          .list(storeId, productId)
          .then(async (rows) => {
            return filterVisible(
              rows,
              (row) => `${row.storeId}\u0000${row.productId}`,
              saleVisible,
            );
          });
        salesCache.set(key, rowsPromise);
        const rows = await rowsPromise;
        return rows;
      },
      listDemandSales: async (asOfDate) => {
        const rows = await deps.sales.listDemandSales(asOfDate);
        return filterVisible(rows, (row) => `${row.storeId}\u0000${row.productId}`, saleVisible);
      },
      listMonthlyTotals: async (storeId, productId) => {
        const rows = await deps.sales.listMonthlyTotals(storeId, productId);
        return filterVisible(
          rows,
          (row) => `${row.storeId}\u0000${row.productId}`,
          saleVisible,
        );
      },
      upsert: async (row) => {
        requirePermission(access, "data-import");
        if (!(await saleVisible(row))) throw new ForbiddenError();
        const result = await deps.sales.upsert(row);
        salesCache.clear();
        return result;
      },
    },
    alerts: {
      list: async (storeId) => {
        const rows = await deps.alerts.list(storeId);
        return filterVisible(
          rows,
          (row) => `${row.storeId}\u0000${row.productId}`,
          alertVisible,
        );
      },
      get: async (id) =>
        getOrForbidden(() => deps.alerts.get(id), alertVisible),
      save: async (row) => {
        if (!(await alertVisible(row))) throw new ForbiddenError();
        return deps.alerts.save(row);
      },
      updateStatus: async (id, status) => {
        requirePermission(access, "ordering");
        const row = await getOrForbidden(
          () => deps.alerts.get(id),
          alertVisible,
        );
        if (!row) return undefined;
        return deps.alerts.updateStatus(id, status);
      },
      delete: async (id) => {
        const row = await getOrForbidden(
          () => deps.alerts.get(id),
          alertVisible,
        );
        if (row) await deps.alerts.delete(id);
      },
      deleteMany: async (ids) => {
        const rows = await deps.alerts.list();
        const visibleIds = new Set((await filterVisible(rows, (row) => row.id, alertVisible)).map((row) => row.id));
        const existingIds = new Set(rows.map((row) => row.id));
        if (ids.some((id) => existingIds.has(id) && !visibleIds.has(id))) throw new ForbiddenError();
        await deps.alerts.deleteMany(ids.filter((id) => visibleIds.has(id)));
      },
      applyDerivedChanges: async (deletedIds, inserted) => {
        if (inserted.length && (await Promise.all(inserted.map(alertVisible))).some((visible) => !visible)) throw new ForbiddenError();
        if (deletedIds.length) {
          const rows = await deps.alerts.list();
          const deletedIdSet = new Set(deletedIds);
          if ((await Promise.all(rows.filter((row) => deletedIdSet.has(row.id)).map(alertVisible))).some((visible) => !visible)) throw new ForbiddenError();
        }
        await deps.alerts.applyDerivedChanges(deletedIds, inserted);
      },
    },
    orders: {
      list: async () => {
        const rows = await deps.orders.list();
        return filterVisible(rows, (row) => row.id, orderVisible);
      },
      nextOrderNumber: deps.orders.nextOrderNumber,
      get: async (id) =>
        getOrForbidden(() => deps.orders.get(id), orderVisible),
      save: async (row) => {
        requirePermission(access, "ordering");
        if (!(await orderVisible(row))) throw new ForbiddenError();
        return deps.orders.save(row);
      },
      update: async (row) => {
        requirePermission(access, "ordering");
        const current = await getOrForbidden(
          () => deps.orders.get(row.id),
          orderVisible,
        );
        if (!current) throw new NotFoundError();
        if (!(await orderVisible(row))) throw new ForbiddenError();
        return deps.orders.update(row);
      },
    },
    vouchers: {
      list: async () => {
        const rows = await deps.vouchers.list();
        const orderById = new Map((await deps.orders.list()).map((order) => [order.id, order]));
        return filterVisible(rows, (row) => row.id, (row) => voucherVisible(row, async (id) => orderById.get(id)));
      },
      get: async (id) =>
        getOrForbidden(() => deps.vouchers.get(id), (voucher) => voucherVisible(voucher, (orderId) => deps.orders.get(orderId))),
      save: async (row) => {
        requirePermission(access, "voucher-confirmation");
        if (!(await voucherVisible(row))) throw new ForbiddenError();
        return deps.vouchers.save(row);
      },
      update: async (row) => {
        requirePermission(access, "voucher-confirmation");
        const current = await getOrForbidden(
          () => deps.vouchers.get(row.id),
          voucherVisible,
        );
        if (!current) throw new NotFoundError();
        return deps.vouchers.update(row);
      },
      saveFile: async (id, mime, body) => {
        requirePermission(access, "voucher-confirmation");
        const row = await getOrForbidden(
          () => deps.vouchers.get(id),
          voucherVisible,
        );
        if (!row) throw new NotFoundError();
        return deps.vouchers.saveFile(id, mime, body);
      },
      getFile: async (id) => {
        const row = await getOrForbidden(
          () => deps.vouchers.get(id),
          voucherVisible,
        );
        return row ? deps.vouchers.getFile(id) : undefined;
      },
    },
    purchaseReceipts: {
      list: async (storeId, productId) => {
        const product = await getProduct(productId);
        if (!product || !storeVisible(storeId) || !allowed(access, nodeForStoreProduct(access.placement!, storeId, product.department))) throw new ForbiddenError();
        return deps.purchaseReceipts.list(storeId, productId);
      },
    },
    purchaseCosts: deps.purchaseCosts,
    imports: {
      listPurchaseCsvs: () => deps.imports.listPurchaseCsvs(),
      listAppliedSourceKeys: () => deps.imports.listAppliedSourceKeys(),
      record: async (...args: Parameters<Deps["imports"]["record"]>) => {
        requirePermission(access, "data-import");
        return deps.imports.record(...args);
      },
      assertImportLineScope: async (input) => {
        requirePermission(access, "data-import");
        const product = await deps.products.get(input.productId);
        const storeOrgUnitId = (await deps.stores.listWithOrgUnit?.())?.find(
          (store) => store.id === input.storeId,
        )?.orgUnitId ?? input.storeOrgUnitId;
        const departments = new Set([
          departmentKeyFromLabel(product?.department ?? input.department),
          departmentKeyFromLabel(input.department),
        ]);
        for (const department of departments) {
          const node = access.placement!.storeNodeIds.has(input.storeId) || access.placement!.departmentNodeIds.has(input.storeId)
            ? nodeForStoreProduct(access.placement!, input.storeId, department)
            : storeOrgUnitId;
          if (!allowed(access, node)) throw new ForbiddenError();
        }
      },
      applyImportLine: async (input) => {
        requirePermission(access, "data-import");
        const product = await deps.products.get(input.productId);
        const placement = access.placement!;
        const node = !product
          ? null
          : placement.storeNodeIds.has(input.storeId) || placement.departmentNodeIds.has(input.storeId)
            ? nodeForStoreProduct(placement, input.storeId, product.department)
            : (await deps.stores.listWithOrgUnit?.())?.find(
                (store) => store.id === input.storeId,
              )?.orgUnitId ?? null;
        if (
          !product ||
          !allowed(access, node)
        )
          throw new ForbiddenError();
        return deps.imports.applyImportLine(input);
      },
    },
    actions: {
      append: async (kind, target, before, after, actor) => {
        if (saasEnabled === false && ["login", "user", "role", "organization", "two-factor-enable", "two-factor-disable", "two-factor-recovery-codes-regenerate", "two-factor-requirement-update"].includes(kind)) return;
        return deps.actions.append(kind, target, before, after, actor ?? { tenantId: access.tenantId, userId: access.user.id, name: access.user.displayName });
      },
      list: async (limit) => {
        requirePermission(access, "tenant-switching");
        return deps.actions.list(limit);
      },
      listByTarget: async (kind, target) => deps.actions.listByTarget(kind, target),
      search: async (filter) => deps.actions.search(filter),
    },
    orderHistory: deps.orderHistory,
    orgUnits: {
      listAll: deps.orgUnits.listAll,
      findById: async (id) => {
        const unit = await deps.orgUnits.findById(id);
        if (unit && !allowed(access, unit.id)) throw new ForbiddenError();
        return unit;
      },
      create: async (unit) => {
        requirePermission(access, "organization-management");
        return deps.orgUnits.create(unit);
      },
      update: async (unit) => {
        requirePermission(access, "organization-management");
        if (!allowed(access, unit.id)) throw new ForbiddenError();
        return deps.orgUnits.update(unit);
      },
      move: async (id, parentId) => {
        requirePermission(access, "organization-management");
        if (!allowed(access, id) || !allowed(access, parentId))
          throw new ForbiddenError();
        return deps.orgUnits.move(id, parentId);
      },
      remove: async (id) => {
        requirePermission(access, "organization-management");
        if (!allowed(access, id)) throw new ForbiddenError();
        return deps.orgUnits.remove(id);
      },
      hasChildren: deps.orgUnits.hasChildren,
      hasMemberships: deps.orgUnits.hasMemberships,
      setSetting: async (orgUnitId, key, value) => {
        requirePermission(access, "organization-management");
        if (!allowed(access, orgUnitId)) throw new ForbiddenError();
        return deps.orgUnits.setSetting(orgUnitId, key, value);
      },
      requirePermission: (permission: Parameters<typeof hasPermission>[1]) =>
        requirePermission(access, permission),
    } as Deps["orgUnits"] & {
      requirePermission(permission: Parameters<typeof hasPermission>[1]): void;
    },

    netTrend: deps.netTrend,
    googleTrends: {
      listByTerm: async (searchTerm) => deps.googleTrends.listByTerm(searchTerm),
      listAll: async () => {
        const rows = await deps.googleTrends.listAll();
        return rows;
      },
      listCategoryTerms: () => deps.googleTrends.listCategoryTerms(),
    },
    pageviews: deps.pageviews,
  } as Deps;
}
