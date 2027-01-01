import type { ImportFormat } from "../domain/salesImport";
import type { PurchaseReceipt } from "../../domain/storeProductStock";
import type { PurchaseCost } from "../domain/purchaseCost";
import type {
  Store,
  Product,
  Stock,
  Sale,
  Alert,
  Order,
  Voucher,
} from "../domain/types";
import type { StockCount, StockDay, StockoutDay } from "../domain/stockHistory";
import type { OrgUnit } from "../domain/orgTree";
import type { PermissionId } from "../domain/permissions";
import type { Placement } from "../domain/placement";
import type { StockMovement } from "../domain/stockMovements";
import type { AsOfActionLog } from "../domain/asOf";
import type {
  AuditLogActor,
  AuditLogFilter,
  AuditLogPage,
} from "../domain/auditLog";
import type { Department } from "../../domain/entities";
import type { GoogleTrendCategoryTerm } from "../domain/googleTrendsTerm";
import type { DemandRow } from "../domain/demandPlanning";
export type { GoogleTrendCategoryTerm } from "../domain/googleTrendsTerm";
export type WikimediaPageviewsResult =
  | { kind: "found"; items: { timestamp: string; views: number }[] }
  | { kind: "articleNotFound" };
export type WikimediaPageviews = {
  fetchDailyViews(
    term: string,
    range: { start: string; end: string },
  ): Promise<WikimediaPageviewsResult>;
};
export type BlueskyPosts = {
  fetchWeeklyPostCount(
    term: string,
    weekStart: string,
  ): Promise<{ count: number; capped: boolean }>;
};
export type StoreWithOrgUnit = Store & { orgUnitId: string | null };
export interface StoreRepository {
  list(): Promise<Store[]>;
  listWithOrgUnit?(): Promise<StoreWithOrgUnit[]>;
  codes(): Promise<{ id: string; name: string; code: string | null }[]>;
  codesForImport(): Promise<
    { id: string; name: string; code: string | null }[]
  >;
  get(id: string): Promise<Store | undefined>;
  create(store: {
    id: string;
    name: string;
    code: string;
    orgUnitId?: string;
  }): Promise<void>;
  addDepartments(storeId: string, departments: Department[]): Promise<void>;
  setOrgUnit(storeId: string, orgUnitId: string): Promise<void>;
}
export interface ProductRepository {
  listBase(): Promise<Product[]>;
  listForImport(): Promise<Product[]>;
  list(
    storeId?: string,
    visibleStoreIds?: readonly string[],
  ): Promise<Product[]>;
  get(
    id: string,
    visibleStoreIds?: readonly string[],
  ): Promise<Product | undefined>;
  updatePrice(id: string, price: number): Promise<Product | undefined>;
  fillMissingPrice(id: string, price: number): Promise<Product | undefined>;
  create(product: Product): Promise<void>;
  updateDepartment(id: string, department: string): Promise<void>;
  updateNetTrendTerm(
    id: string,
    term: string | null,
  ): Promise<Product | undefined>;
  getNetTrendProduct?(id: string): Promise<Product | undefined>;
}
export type NetTrendRepository = {
  listWeekly(
    productId: string,
    term: string,
    weekStarts: string[],
  ): Promise<{ weekStart: string; views: number; fetchedAt: string }[]>;
  saveWeekly(
    productId: string,
    term: string,
    weeks: { weekStart: string; views: number }[],
    fetchedAt: string,
  ): Promise<void>;
  getArticleCheck(
    productId: string,
    term: string,
  ): Promise<{ articleFound: boolean; checkedAt: string } | null>;
  saveArticleCheck(
    productId: string,
    term: string,
    articleFound: boolean,
    checkedAt: string,
  ): Promise<void>;
  listBlueskyWeekly(
    productId: string,
    term: string,
    weekStarts: string[],
  ): Promise<
    { weekStart: string; count: number; capped: boolean; fetchedAt: string }[]
  >;
  saveBlueskyWeekly(
    productId: string,
    term: string,
    weeks: { weekStart: string; count: number; capped: boolean }[],
    fetchedAt: string,
  ): Promise<void>;
};
export type GoogleTrendRow = { searchTerm: string; weekStart: string; value: number; fetchedAt: string };
export interface GoogleTrendsRepository {
  listByTerm(searchTerm: string): Promise<GoogleTrendRow[]>;
  listAll(): Promise<GoogleTrendRow[]>;
  listCategoryTerms(): Promise<GoogleTrendCategoryTerm[]>;
}
export interface StockRepository {
  list(storeId?: string, productId?: string): Promise<Stock[]>;
  upsert(value: Stock): Promise<void>;
}
export interface StockMovementRepository {
  list(
    storeId?: string,
    productId?: string,
    asOf?: string,
  ): Promise<StockMovement[]>;
  append(value: StockMovement): Promise<void>;
}
export type StockImportLine = {
  storeId: string;
  productId: string;
  asOf: string;
  onHand: number;
  inTransit: number;
  onOrder: number;
  backfilled: boolean;
};
export interface StockImportLineRepository {
  find(
    storeId: string,
    productId: string,
    asOf: string,
  ): Promise<StockImportLine | null>;
  record(line: StockImportLine): Promise<void>;
}
export type StockHistoryRepository = {
  listSince(date: string): Promise<StockDay[]>;
  listStockoutDays(): Promise<StockoutDay[]>;
};
export type StockCountRepository = {
  list(storeId?: string): Promise<StockCount[]>;
  apply(input: {
    storeId: string;
    productId: string;
    countedOn: string;
    countedQuantity: number;
  }): Promise<void>;
};
export interface SalesRepository {
  list(storeId?: string, productId?: string): Promise<Sale[]>;
  listMonthlyTotals(storeId?: string, productId?: string): Promise<MonthlySale[]>;
  listDemandSales(asOfDate: string): Promise<DemandRow[]>;
  upsert(value: Sale): Promise<void>;
}
export type MonthlySale = {
  storeId: string;
  productId: string;
  soldOn: string;
  quantity: number;
};
export type SalesAmountRow = {
  storeId: string;
  productId: string;
  period: string;
  amount: number;
  unit: "yen" | "million_yen";
  source: string | null;
};
export interface SalesAmountRepository {
  listMonthly(storeId?: string, productId?: string): Promise<SalesAmountRow[]>;
}
export interface AlertRepository {
  list(storeId?: string): Promise<Alert[]>;
  get(id: string): Promise<Alert | undefined>;
  save(value: Alert): Promise<void>;
  updateStatus(id: string, status: Alert["status"]): Promise<Alert | undefined>;
  delete(id: string): Promise<void>;
  deleteMany(ids: string[]): Promise<void>;
  applyDerivedChanges(deletedIds: string[], inserted: Alert[]): Promise<void>;
}
export interface OrderRepository {
  list(): Promise<Order[]>;
  nextOrderNumber(): Promise<number>;
  get(id: string): Promise<Order | undefined>;
  save(value: Order): Promise<void>;
  update(value: Order): Promise<void>;
}
export interface VoucherRepository {
  list(): Promise<Voucher[]>;
  get(id: string): Promise<Voucher | undefined>;
  save(value: Voucher): Promise<void>;
  update(value: Voucher): Promise<void>;
  saveFile(id: string, mime: string, body: ArrayBuffer): Promise<void>;
  getFile(id: string): Promise<{ mime: string; body: ArrayBuffer } | undefined>;
}
export interface PurchaseCostRepository {
  list(): Promise<PurchaseCost[]>;
  apply(cost: PurchaseCost): Promise<void>;
  replaceAll(costs: PurchaseCost[]): Promise<void>;
  isRebuilt(): Promise<boolean>;
  markRebuilt(rebuiltAt: string): Promise<void>;
}
export interface ImportRepository {
  listPurchaseCsvs(): Promise<string[]>;
  listAppliedSourceKeys(): Promise<string[]>;
  record(
    kind: string,
    csv: string,
    inserted: number,
    rejected: number,
  ): Promise<void>;
  assertImportLineScope(input: ImportLineScope): Promise<void>;
  applyImportLine(input: ImportLineWrite): Promise<"applied" | "duplicate">;
}
export type ImportLineScope = {
  storeId: string;
  storeOrgUnitId: string | null;
  productId: string;
  department: string;
};
export interface PurchaseReceiptRepository {
  list(storeId: string, productId: string): Promise<PurchaseReceipt[]>;
}
export type ImportLineWrite = {
  sourceKey: string;
  format: ImportFormat;
  importedAt: string;
  storeId: string;
  productId: string;
  date: string;
  kind: "sale" | "purchase";
  quantity: number;
  orderedOn: string | null;
  amount?: number | null;
};
export interface ActionLogRepository {
  append(
    kind: string,
    target: string,
    before: unknown,
    after: unknown,
    actor?: AuditLogActor,
  ): Promise<void>;
  list(limit: number): Promise<unknown[]>;
  listByTarget(kind: string, target: string): Promise<AsOfActionLog[]>;
  search(filter: AuditLogFilter): Promise<AuditLogPage>;
}
export interface OrgUnitDeps {
  listAll(): Promise<OrgUnit[]>;
  findById(id: string): Promise<OrgUnit | null>;
  create(unit: OrgUnit): Promise<void>;
  update(unit: OrgUnit): Promise<void>;
  move(id: string, parentId: string): Promise<void>;
  remove(id: string): Promise<void>;
  hasChildren(id: string): Promise<boolean>;
  hasMemberships(id: string): Promise<boolean>;
  setSetting(orgUnitId: string, key: string, value: string): Promise<void>;
}
export type Deps = {
  stores: StoreRepository;
  products: ProductRepository;
  stock: StockRepository;
  stockImportLines?: StockImportLineRepository;
  stockMovements?: StockMovementRepository;
  stockHistory: StockHistoryRepository;
  stockCounts: StockCountRepository;
  sales: SalesRepository;
  alerts: AlertRepository;
  orders: OrderRepository;
  vouchers: VoucherRepository;
  imports: ImportRepository;
  purchaseReceipts: PurchaseReceiptRepository;
  purchaseCosts: PurchaseCostRepository;
  actions: ActionLogRepository;
  orderHistory: { list(): Promise<OrderHistory[]> };
  orgUnits: OrgUnitDeps;
  netTrend?: NetTrendRepository;
  salesAmounts?: SalesAmountRepository;
  googleTrends: GoogleTrendsRepository;
  pageviews?: WikimediaPageviews;
  bluesky?: BlueskyPosts;
};
export type OrderHistory = {
  productId: string;
  supplier: string;
  orderedAt: string;
  receivedOn: string | null;
};
export type User = {
  id: string;
  displayName: string;
  passwordHash: string;
  disabled: boolean;
  roleId?: string;
  tenantId?: string | null;
  email?: string;
};
export type SessionRecord = { userId: string; expiresAt: string };
export type AccessContextData = {
  role: { id: string; name: string } | undefined;
  permissions: PermissionId[];
  units: OrgUnit[];
  affiliatedUnitIds: string[];
  placement: Placement;
};
export interface UserRepository {
  get(id: string): Promise<User | undefined>;
  upsert(user: User): Promise<void>;
  findByTenantAndEmail?(tenantId: string, email: string): Promise<User[]>;
}
export interface SessionRepository {
  create(tokenHash: string, record: SessionRecord): Promise<void>;
  get(tokenHash: string): Promise<SessionRecord | undefined>;
  delete(tokenHash: string): Promise<void>;
  deleteForUser(userId: string): Promise<void>;
}
export type AuthDeps = {
  users: UserRepository;
  actions?: ActionLogRepository;
  sessions: SessionRepository & {
    getUser?(
      tokenHash: string,
    ): Promise<{ record: SessionRecord; user: User } | undefined>;
  };
  roles?: {
    permissionsOf(roleId: string): Promise<PermissionId[]>;
    get(roleId: string): Promise<{ id: string; name: string } | undefined>;
  };
  tenants?: {
    get(id: string): Promise<{ id: string; name: string } | undefined>;
    list?(): Promise<Array<{ id: string; name: string }>>;
  };
  orgUnits?: {
    listAll(): Promise<OrgUnit[]>;
    affiliatedUnitIds(userId: string): Promise<string[]>;
    placement(tenantId: string): Promise<Placement>;
  };
  loadAccessContextData?(
    user: User,
    tenantHeader: string | null,
  ): Promise<AccessContextData>;
  twoFactor?: import("./twoFactor").TwoFactorRepository;
};

export type GoogleTrendsFetchRepository = {
  listRequests(): Promise<{ taskId: string; searchTerm: string; requestedAt: string }[]>;
  listTerms(): Promise<string[]>;
  saveSeries(searchTerm: string, weeks: { weekStart: string; value: number }[], fetchedAt: string): Promise<void>;
  deleteRequest(taskId: string): Promise<void>;
  saveRequest(taskId: string, searchTerm: string, requestedAt: string): Promise<void>;
  saveFailure(searchTerm: string, failedAt: string, reason: string): Promise<void>;
  listUnresolvedFailures(failedOn: string): Promise<{ searchTerm: string; failedAt: string; reason: string }[]>;
};
