import type { Deps, ImportLineWrite, OrderHistory, MonthlySale, StoreWithOrgUnit } from "../../usecases/ports";
import type { PurchaseReceipt } from "../../../domain/storeProductStock";
import type {
  Store,
  Product,
  Stock,
  Sale,
  Alert,
  Order,
  Voucher,
} from "../../domain/types";
import type { OrgUnit } from "../../domain/orgTree";
import type { PurchaseCost } from "../../domain/purchaseCost";
import { WikimediaPageviews } from "../wikimedia/WikimediaPageviews";
import { BlueskyPosts } from "../bluesky/BlueskyPosts";
import type { GoogleTrendCategoryTerm } from "../../domain/googleTrendsTerm";
import type { NetTrendRepository } from "../../usecases/ports";
import type { StockMovement } from "../../domain/stockMovements";
import type { AsOfActionLog } from "../../domain/asOf";
import type { AuditLogActor, AuditLogFilter, AuditLogPage } from "../../domain/auditLog";
import type { Department } from "../../../domain/entities";
import type { SalesAmountRow, GoogleTrendRow } from "../../usecases/ports";

type MemoryActionRow = {
  id: string;
  kind: string;
  target: string;
  before: unknown;
  after: unknown;
  at: string;
  tenantId: string | null;
  actorUserId: string | null;
  actorName: string | null;
};
const auditTargetMatches = (row: MemoryActionRow, target: string) =>
  row.target === target || JSON.stringify(row.before).includes(target) || JSON.stringify(row.after).includes(target);
import type { StockCount, StockDay, StockoutDay } from "../../domain/stockHistory";
import { demandRowsOf } from "../../domain/demandPlanning";
export class MemoryDeps implements Deps {
  constructor(readonly tenantId: string | null = null, options: { googleTrends?: GoogleTrendRow[] } = {}) {
    this.googleTrendsData = options.googleTrends ?? [];
    if (tenantId === "A") {
      this.storesData.push({ id: "S", name: "Store", departments: ["book"] });
      this.productsData.push({ id: "P-001", name: "Product", code: "C", jan: "J", department: "book", condition: "new", price: 1, leadTimeDays: 1, safetyStock: 1, targetStock: 1, netTrendTerm: null });
      this.stocks.push({ storeId: "S", productId: "P-001", onHand: 1, inTransit: 0, onOrder: 0, asOf: "2026-12-20" });
      this.stockMovementsData.push({ storeId: "S", productId: "P-001", occurredOn: "2026-12-20", kind: "opening", onHandDelta: 1, inTransitDelta: 0, onOrderDelta: 0 });
    }
  }
  storesData: Store[] = [];
  productsData: Product[] = [];
  stocks: Stock[] = [];
  stockMovementsData: StockMovement[] = [];
  stockDailyData: StockDay[] = [];
  stockCountsData: StockCount[] = [];
  dailySalesPairs = new Set<string>();
  storeOrgUnitsData: { storeId: string; orgUnitId: string }[] = [];
  salesData: Sale[] = [];
  alertsData: Alert[] = [];
  ordersData: Order[] = [];
  vouchersData: Voucher[] = [];
  logs: unknown[] = [];
  orgUnitsData: OrgUnit[] = [];
  membershipsData: { userId: string; orgUnitId: string }[] = [];
  orgUnitSettingsData: { orgUnitId: string; key: string; value: string }[] = [];
  files = new Map<string, { mime: string; body: ArrayBuffer }>();
  netTrendRows: { productId: string; term: string; weekStart: string; views: number; fetchedAt: string }[] = [];
  articleChecks: { productId: string; term: string; articleFound: boolean; checkedAt: string }[] = [];
  blueskyRows: { productId: string; term: string; weekStart: string; count: number; capped: boolean; fetchedAt: string }[] = [];
  googleTrendsData: GoogleTrendRow[] = [];
  googleTrends = {
    listByTerm: async (searchTerm: string) => this.googleTrendsData.filter((row) => row.searchTerm === searchTerm),
    listAll: async () => this.googleTrendsData,
    listCategoryTerms: async (): Promise<GoogleTrendCategoryTerm[]> => this.googleTrendsData.length === 0 ? [] : [{ category: "本・コミック", searchTerm: this.googleTrendsData[0].searchTerm }],
  };
  stores = {
    list: async () =>
      this.storesData.map((store) => ({
        ...store,
        unhandledAlertCount: this.alertsData.filter(
          (alert) => alert.storeId === store.id && alert.status === "未対応",
        ).length,
      })),
    listWithOrgUnit: async (): Promise<StoreWithOrgUnit[]> =>
      (await this.stores.list()).map((store) => ({
        ...store,
        orgUnitId: this.storeOrgUnitsData.find((link) => link.storeId === store.id)?.orgUnitId ?? null,
      })),
    codes: async () =>
      this.storesData.map(({ id, name, code }) => ({
        id,
        name,
        code: code ?? null,
      })),
    codesForImport: async () => this.stores.codes(),
    get: async (id: string) => this.storesData.find((x) => x.id === id),
    create: async (store: { id: string; name: string; code: string; orgUnitId?: string }) => {
      this.storesData.push({ ...store, departments: [] });
      if (store.orgUnitId) this.storeOrgUnitsData.push({ storeId: store.id, orgUnitId: store.orgUnitId });
    },
    addDepartments: async (storeId: string, departments: Department[]) => {
      const store = this.storesData.find((candidate) => candidate.id === storeId);
      if (store) store.departments = [...new Set([...store.departments, ...departments])];
    },
    setOrgUnit: async (storeId: string, orgUnitId: string) => {
      const link = this.storeOrgUnitsData.find((value) => value.storeId === storeId);
      if (link) link.orgUnitId = orgUnitId;
      else this.storeOrgUnitsData.push({ storeId, orgUnitId });
    },
  };
  products = {
    listBase: async () => this.productsData,
    listForImport: async () => this.productsData,
    list: async () => this.productsData,
    get: async (id: string) => this.productsData.find((x) => x.id === id),
    updatePrice: async (id: string, price: number) => {
      const p = this.productsData.find((x) => x.id === id);
      if (p) p.price = price;
      return p;
    },
    fillMissingPrice: async (id: string, price: number) => {
      const p = this.productsData.find((x) => x.id === id);
      if (p?.price === 0) p.price = price;
      return p;
    },

    create: async (product: Product) => { this.productsData.push(product); },
    updateDepartment: async (id: string, department: string) => {
      const product = this.productsData.find((value) => value.id === id);
      if (product) product.department = department;
    },
    updateNetTrendTerm: async (id: string, term: string | null) => { const p = this.productsData.find(x => x.id === id); if (p) p.netTrendTerm = term; return p; },

  };
  netTrend: NetTrendRepository = { listWeekly: async (productId, term, weekStarts) => weekStarts.map(weekStart => this.netTrendRows.find(row => row.productId === productId && row.term === term && row.weekStart === weekStart)).filter((row): row is typeof this.netTrendRows[number] => Boolean(row)).map(row => ({ weekStart: row.weekStart, views: row.views, fetchedAt: row.fetchedAt })), saveWeekly: async (productId, term, weeks, fetchedAt) => { for (const week of weeks) { const old = this.netTrendRows.find(row => row.productId === productId && row.term === term && row.weekStart === week.weekStart); if (old) Object.assign(old, { views: week.views, fetchedAt }); else this.netTrendRows.push({ productId, term, ...week, fetchedAt }); } }, getArticleCheck: async (productId, term) => this.articleChecks.find(row => row.productId === productId && row.term === term) ?? null, saveArticleCheck: async (productId, term, articleFound, checkedAt) => { const old = this.articleChecks.find(row => row.productId === productId && row.term === term); if (old) Object.assign(old, { articleFound, checkedAt }); else this.articleChecks.push({ productId, term, articleFound, checkedAt }); }, listBlueskyWeekly: async (productId, term, weekStarts) => weekStarts.map(weekStart => this.blueskyRows.find(row => row.productId === productId && row.term === term && row.weekStart === weekStart)).filter((row): row is typeof this.blueskyRows[number] => Boolean(row)).map(row => ({ weekStart: row.weekStart, count: row.count, capped: row.capped, fetchedAt: row.fetchedAt })), saveBlueskyWeekly: async (productId, term, weeks, fetchedAt) => { for (const week of weeks) { const old = this.blueskyRows.find(row => row.productId === productId && row.term === term && row.weekStart === week.weekStart); if (old) Object.assign(old, { count: week.count, capped: week.capped, fetchedAt }); else this.blueskyRows.push({ productId, term, ...week, fetchedAt }); } } };
  pageviews = new WikimediaPageviews(fetch);
  bluesky = new BlueskyPosts(fetch);
  stock = {
    list: async (storeId?: string, productId?: string) =>
      this.stocks.filter(
        (x) =>
          (!storeId || x.storeId === storeId) &&
          (!productId || x.productId === productId),
      ),
    upsert: async (v: Stock) => {
      const index = this.stocks.findIndex((row) => row.storeId === v.storeId && row.productId === v.productId);
      const previous = index >= 0 ? this.stocks[index] : undefined;
      const onHandDelta = v.onHand - (previous?.onHand ?? 0);
      const inTransitDelta = v.inTransit - (previous?.inTransit ?? 0);
      const onOrderDelta = v.onOrder - (previous?.onOrder ?? 0);
      if (!previous || onHandDelta !== 0 || inTransitDelta !== 0 || onOrderDelta !== 0)
        this.stockMovementsData.push({ storeId: v.storeId, productId: v.productId, occurredOn: v.asOf, kind: "adjustment", onHandDelta, inTransitDelta, onOrderDelta });
      if (index >= 0) this.stocks[index] = v; else this.stocks.push(v);
      if (/^\d{4}-\d{2}-\d{2}$/.test(v.asOf)) {
        const history = this.stockDailyData.find((row) => row.storeId === v.storeId && row.productId === v.productId && row.date === v.asOf);
        if (history) history.onHand = v.onHand;
        else this.stockDailyData.push({ storeId: v.storeId, productId: v.productId, date: v.asOf, onHand: v.onHand });
      }
    },
  };
  salesAmountsData: SalesAmountRow[] = [];
  salesAmounts = {
    listMonthly: async (storeId?: string, productId?: string) =>
      this.salesAmountsData.filter((row) => (!storeId || row.storeId === storeId) && (!productId || row.productId === productId)),
  };
  stockMovements = {
    list: async (storeId?: string, productId?: string, asOf?: string) => this.stockMovementsData.filter((movement) => (!storeId || movement.storeId === storeId) && (!productId || movement.productId === productId) && (!asOf || movement.occurredOn <= asOf)),
    append: async (movement: StockMovement) => { this.stockMovementsData.push(movement); },
  };
  stockHistory = {
    listSince: async (date: string) => this.stockDailyData.filter((row) => row.date >= date),
    listStockoutDays: async (): Promise<StockoutDay[]> => this.stockDailyData.filter((row) => row.onHand <= 0 && (this.dailySalesPairs.has(`${row.storeId}\u0000${row.productId}`) || this.salesData.some((sale) => sale.storeId === row.storeId && sale.productId === row.productId && sale.soldOn.slice(8, 10) !== "01"))).map(({ storeId, productId, date }) => ({ storeId, productId, date })),
  };
  stockCounts = {
    list: async (storeId?: string) => this.stockCountsData.filter((row) => !storeId || row.storeId === storeId),
    apply: async (input: { storeId: string; productId: string; countedOn: string; countedQuantity: number }) => {
      const stock = this.stocks.find((row) => row.storeId === input.storeId && row.productId === input.productId);
      const existing = this.stockCountsData.find((row) => row.storeId === input.storeId && row.productId === input.productId && row.countedOn === input.countedOn);
      const bookQuantity = existing?.bookQuantity ?? stock?.onHand ?? 0;
      const count = { ...input, bookQuantity, difference: input.countedQuantity - bookQuantity };
      const index = this.stockCountsData.findIndex((row) => row.storeId === input.storeId && row.productId === input.productId && row.countedOn === input.countedOn);
      if (index >= 0) this.stockCountsData[index] = count; else this.stockCountsData.push(count);
      await this.stock.upsert({ storeId: input.storeId, productId: input.productId, onHand: input.countedQuantity, inTransit: stock?.inTransit ?? 0, onOrder: stock?.onOrder ?? 0, asOf: stock && stock.asOf > input.countedOn ? stock.asOf : input.countedOn });
    },
  };
  sales = {
    list: async (storeId?: string, productId?: string) =>
      this.salesData.filter(
        (x) =>
          (!storeId || x.storeId === storeId) &&
          (!productId || x.productId === productId),
      ),
    listDemandSales: async (asOfDate: string) =>
      demandRowsOf(this.salesData, asOfDate, true),
    listMonthlyTotals: async (storeId?: string, productId?: string) => {
      const totals = new Map<string, MonthlySale>();
      for (const sale of this.salesData) {
        if (storeId && sale.storeId !== storeId) continue;
        if (productId && sale.productId !== productId) continue;
        const soldOn = `${sale.soldOn.slice(0, 7)}-01`;
        const key = `${sale.storeId}\u0000${sale.productId}\u0000${soldOn}`;
        const current = totals.get(key);
        if (current) current.quantity += sale.quantity;
        else totals.set(key, { storeId: sale.storeId, productId: sale.productId, soldOn, quantity: sale.quantity });
      }
      return [...totals.values()];
    },
    upsert: async (v: Sale) => {
      this.dailySalesPairs.add(`${v.storeId}\u0000${v.productId}`);
      const index = this.salesData.findIndex((row) => row.storeId === v.storeId && row.productId === v.productId && row.soldOn === v.soldOn);
      if (index >= 0) this.salesData[index] = v; else this.salesData.push(v);
    },
  };
  alerts = {
    list: async (storeId?: string) =>
      this.alertsData.filter((x) => !storeId || x.storeId === storeId),
    get: async (id: string) => this.alertsData.find((x) => x.id === id),
    save: async (v: Alert) => {
      this.alertsData.push(v);
    },
    updateStatus: async (id: string, status: Alert["status"]) => {
      const v = this.alertsData.find((x) => x.id === id);
      if (v) v.status = status;
      return v;
    },
    delete: async (id: string) => {
      this.alertsData = this.alertsData.filter((x) => x.id !== id);
    },
    deleteMany: async (ids: string[]) => {
      const idSet = new Set(ids);
      this.alertsData = this.alertsData.filter((x) => !idSet.has(x.id));
    },
    applyDerivedChanges: async (deletedIds: string[], inserted: Alert[]) => {
      const idSet = new Set(deletedIds);
      this.alertsData = [...this.alertsData.filter((alert) => !idSet.has(alert.id)), ...inserted];
    },
  };
  historyData: OrderHistory[] = [];
  orderHistory = { list: async () => this.historyData };
  orders = {
    list: async () => this.ordersData,
    nextOrderNumber: async () => {
      const legacyCount = this.ordersData.filter((order) => order.displayNumber === undefined).length;
      const storedMaximum = this.ordersData.reduce((largest, order) => {
        const match = /^O-(\d+)$/.exec(order.displayNumber ?? order.id);
        return match ? Math.max(largest, Number(match[1])) : largest;
      }, 0);
      return Math.max(legacyCount, storedMaximum) + 1;
    },
    get: async (id: string) => this.ordersData.find((x) => x.id === id),
    save: async (v: Order) => {
      this.ordersData.push(v);
    },
    update: async (v: Order) => {
      const i = this.ordersData.findIndex((x) => x.id === v.id);
      if (i >= 0) this.ordersData[i] = v;
    },
  };
  vouchers = {
    list: async () => this.vouchersData,
    get: async (id: string) => this.vouchersData.find((x) => x.id === id),
    save: async (v: Voucher) => {
      this.vouchersData.push(v);
    },
    update: async (v: Voucher) => {
      const i = this.vouchersData.findIndex((x) => x.id === v.id);
      if (i >= 0) this.vouchersData[i] = v;
    },
    saveFile: async (id: string, mime: string, body: ArrayBuffer) => {
      this.files.set(id, { mime, body });
    },
    getFile: async (id: string) => this.files.get(id),
  };
  purchaseReceiptsData: PurchaseReceipt[] = [];
  purchaseReceipts = { list: async (storeId: string, productId: string) => this.purchaseReceiptsData.filter((row) => row.storeId === storeId && row.productId === productId) };
  importedLinesData: { sourceKey: string; format: string; importedAt: string }[] = [];
  importCsvData: { kind: string; csv: string }[] = [];
  purchaseCostsData: PurchaseCost[] = [];
  purchaseCostRebuilt = false;
  purchaseCosts = {
    list: async (): Promise<PurchaseCost[]> => this.purchaseCostsData.map((cost) => ({ ...cost })),
    apply: async (cost: PurchaseCost) => {
      const index = this.purchaseCostsData.findIndex((row) => row.productId === cost.productId);
      if (index < 0) this.purchaseCostsData.push({ ...cost });
      else if (cost.arrivedOn >= this.purchaseCostsData[index].arrivedOn) this.purchaseCostsData[index] = { ...cost };
    },
    replaceAll: async (costs: PurchaseCost[]) => {
      this.purchaseCostsData = costs.map((cost) => ({ ...cost }));
    },
    isRebuilt: async () => this.purchaseCostRebuilt,
    markRebuilt: async () => {
      this.purchaseCostRebuilt = true;
    },
  };
  imports = {
    listPurchaseCsvs: async (): Promise<string[]> =>
      this.importCsvData.filter((row) => row.kind === "smaregi-purchase").map((row) => row.csv),
    listAppliedSourceKeys: async (): Promise<string[]> =>
      this.importedLinesData.map((line) => line.sourceKey),
    record: async (kind: string, csv: string) => {
      this.importCsvData.push({ kind, csv });
    },
    assertImportLineScope: async () => {},
    applyImportLine: async (input: ImportLineWrite) => {
      if (this.importedLinesData.some((line) => line.sourceKey === input.sourceKey))
        return "duplicate" as const;
      const stockIndex = this.stocks.findIndex(
        (row) => row.storeId === input.storeId && row.productId === input.productId,
      );
      const currentStock = stockIndex >= 0 ? this.stocks[stockIndex] : undefined;
      const stock = {
        storeId: input.storeId,
        productId: input.productId,
        onHand: (currentStock?.onHand ?? 0) + (input.kind === "purchase" ? input.quantity : -input.quantity),
        inTransit: currentStock?.inTransit ?? 0,
        onOrder: currentStock?.onOrder ?? 0,
        asOf: currentStock && currentStock.asOf > input.date ? currentStock.asOf : input.date,
      };
      await this.stock.upsert(stock);
      if (input.kind === "purchase") this.purchaseReceiptsData.push({ id: input.sourceKey, storeId: input.storeId, productId: input.productId, orderedOn: input.orderedOn, receivedOn: input.date, quantity: input.quantity, supplierName: null });
      await this.stockMovements.append({ storeId: input.storeId, productId: input.productId, occurredOn: input.date, kind: input.kind, onHandDelta: input.kind === "purchase" ? input.quantity : -input.quantity, inTransitDelta: 0, onOrderDelta: 0 });
      if (input.kind === "sale") {
        const saleIndex = this.salesData.findIndex(
          (row) =>
            row.storeId === input.storeId &&
            row.productId === input.productId &&
            row.soldOn === input.date,
        );
        const sale = {
          storeId: input.storeId,
          productId: input.productId,
          soldOn: input.date,
          quantity: (saleIndex >= 0 ? this.salesData[saleIndex].quantity : 0) + input.quantity,
          amount: saleIndex >= 0 && (this.salesData[saleIndex].amount == null || input.amount == null)
            ? null
            : (this.salesData[saleIndex]?.amount ?? 0) + (input.amount ?? 0),
        };
        if (saleIndex >= 0) this.salesData[saleIndex] = sale;
        else this.salesData.push(sale);
      }
      this.importedLinesData.push({
        sourceKey: input.sourceKey,
        format: input.format,
        importedAt: input.importedAt,
      });
      return "applied" as const;
    },
  };
  actions = {
    append: async (
      kind: string,
      target: string,
      before: unknown,
      after: unknown,
      actor?: AuditLogActor,
    ) => {
      this.logs.push({
        id: crypto.randomUUID(),
        kind,
        target,
        before,
        after,
        at: new Date().toISOString(),
        tenantId: actor ? actor.tenantId : this.tenantId,
        actorUserId: actor?.userId ?? null,
        actorName: actor?.name ?? null,
      });
    },
    search: async (filter: AuditLogFilter): Promise<AuditLogPage> => {
      const rows = (this.logs as MemoryActionRow[])
        .filter(
          (row) =>
            row.tenantId === filter.tenantId &&
            (filter.kind === undefined || row.kind === filter.kind) &&
            (filter.actorUserId === undefined || row.actorUserId === filter.actorUserId) &&
            (filter.target === undefined || auditTargetMatches(row, filter.target)) &&
            (filter.from === undefined || row.at >= filter.from) &&
            (filter.to === undefined || row.at <= filter.to),
        )
        .reverse()
        .sort((left, right) => right.at.localeCompare(left.at));
      return {
        items: rows.slice(filter.offset, filter.offset + filter.limit).map((row) => ({
          id: row.id,
          kind: row.kind,
          target: row.target,
          at: row.at,
          actorUserId: row.actorUserId,
          actorName: row.actorName,
          before: row.before,
          after: row.after,
        })),
        total: rows.length,
        actors: [...new Map(
          (this.logs as MemoryActionRow[])
            .filter((row) => row.tenantId === filter.tenantId && row.actorUserId && row.actorName)
            .map((row) => [row.actorUserId!, { userId: row.actorUserId!, name: row.actorName! }]),
        ).values()].sort((left, right) => left.name.localeCompare(right.name)),
        kinds: [...new Set((this.logs as MemoryActionRow[]).filter((row) => row.tenantId === filter.tenantId).map((row) => row.kind))].sort(),
      };
    },
    list: async (limit: number) => this.logs.slice(-limit).reverse(),
    listByTarget: async (kind: string, target: string) =>
      this.logs.filter((log): log is AsOfActionLog => {
        if (typeof log !== "object" || log === null) return false;
        const row = log as Record<string, unknown>;
        return row.kind === kind && row.target === target && typeof row.at === "string";
      }),
  };
  orgUnits = {
    listAll: async () =>
      this.orgUnitsData.filter((unit) => unit.tenantId === this.tenantId),
    findById: async (id: string) =>
      this.orgUnitsData.find(
        (unit) => unit.tenantId === this.tenantId && unit.id === id,
      ) ?? null,
    create: async (unit: OrgUnit) => {
      this.orgUnitsData.push(unit);
    },
    update: async (unit: OrgUnit) => {
      const index = this.orgUnitsData.findIndex(
        (current) =>
          current.id === unit.id && current.tenantId === this.tenantId,
      );
      if (index >= 0) this.orgUnitsData[index] = unit;
    },
    move: async (id: string, parentId: string) => {
      const unit = this.orgUnitsData.find(
        (current) => current.id === id && current.tenantId === this.tenantId,
      );
      if (unit) unit.parentId = parentId;
    },
    remove: async (id: string) => {
      this.orgUnitsData = this.orgUnitsData.filter(
        (unit) => !(unit.id === id && unit.tenantId === this.tenantId),
      );
    },
    hasChildren: async (id: string) =>
      this.orgUnitsData.some(
        (unit) => unit.tenantId === this.tenantId && unit.parentId === id,
      ),
    hasMemberships: async (id: string) =>
      this.membershipsData.some((membership) => membership.orgUnitId === id),
    setSetting: async (orgUnitId: string, key: string, value: string) => {
      const existing = this.orgUnitSettingsData.find(
        (setting) => setting.orgUnitId === orgUnitId && setting.key === key,
      );
      if (existing) existing.value = value;
      else this.orgUnitSettingsData.push({ orgUnitId, key, value });
    },
  };
}
