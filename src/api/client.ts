import type { NetTrendView, ProductDemandForecastView } from "../domain/entities";
import { selectedAsOfForApi } from "./timePoint";
import type { AuditLogItem } from "../audit-logs/domain/auditLog";
import type { StoreProductStockView } from "../domain/storeProductStock";
export type { StoreProductStockView } from "../domain/storeProductStock";
import type { Dashboard } from "../server/usecases/dashboard";
import type {
  AmountOutlookRow,
  ProductAmountOutlook,
} from "../server/usecases/amountOutlook";
import type { InventoryRow as InventoryRowView } from "../server/usecases/alerts";
import type {
  Alert,
  Order,
  Product,
  Store,
  Voucher,
} from "../server/domain/types";

export type AuthUser = {
  userId: string;
  displayName: string;
  roleId?: string;
  permissions?: string[];
  tenantId?: string | null;
  tenantName?: string | null;
  timePointEnabled?: boolean;
  importPurchaseEnabled?: boolean;
  demandForecastEnabled?: boolean;
  twoFactorAvailable?: boolean;
  auditLogAvailable?: boolean;
};
export type AlertAmounts = {
  price: number;
  unitCost: number | null;
  effectiveStock: number;
  targetStock: number;
  quantity: number;
  stockValueAmount: number | null;
  purchaseAmount: number | null;
  profitAmount: number | null;
  stockDays: number | null;
};
export type AlertView = Alert & AlertAmounts & {
  productName?: string;
  storeName?: string;
};
export type DashboardView = Dashboard;
export type InventoryRow = InventoryRowView;
export type OrgUnit = {
  id: string;
  name: string;
  orgUnitDisplayName?: string;
  kind: string;
  parentId: string | null;
  tenantId: string;
};
export type ManagedUser = {
  id: string;
  displayName: string;
  orgUnitIds: string[];
  roleId?: string;
  tenantId?: string;
  disabled?: boolean;
};
export type Tenant = { id: string; name: string };
export type OrgStore = {
  id: string;
  name: string;
  code?: string;
  orgUnitId: string | null;
};
export type RoleView = {
  id: string;
  tenantId?: string | null;
  name: string;
  kind: "super-admin" | "owner" | "custom";
  permissions: string[];
  userCount: number;
};
export type { AuditLogItem };
export type AuditLogResponse = { items: AuditLogItem[]; total: number; actors: Array<{ userId: string; name: string }>; kinds: string[] };

export const SESSION_EXPIRED_EVENT = "session-expired";
let selectedTenantId: string | null = null;
export const setSelectedTenantId = (tenantId: string | null): void => {
  selectedTenantId = tenantId;
  prefetched.clear();
  prefetchQueue.length = 0;
  queuedPrefetchKeys.clear();
  storesReadKey = undefined;
  storesReadPromise = undefined;
};

const withAsOf = (path: string): string => {
  const asOf = selectedAsOfForApi();
  if (asOf === null || path.startsWith("auth/")) return path;
  return `${path}${path.includes("?") ? "&" : "?"}asOf=${encodeURIComponent(asOf)}`;
};

export const prefetchRead = (path: string): void => {
  const readPath = withAsOf(path);
  const key = prefetchKey(readPath);
  if (
    prefetched.has(key) ||
    readsInFlight.has(key) ||
    prefetchInFlight.has(key) ||
    queuedPrefetchKeys.has(key)
  ) return;
  if (readsInFlight.size > 0 || prefetchInFlight.size > 0) {
    prefetchQueue.push({ path, key });
    queuedPrefetchKeys.add(key);
    return;
  }
  startPrefetch(readPath, key);
};

const readOnce = <T>(path: string): Promise<T> => {
  const readPath = withAsOf(path);
  const key = prefetchKey(readPath);
  const hit = prefetched.get(key);
  if (hit !== undefined) {
    prefetched.delete(key);
    if (!prefetchInFlight.has(key)) startNextPrefetch();
    return hit as Promise<T>;
  }
  removeQueuedPrefetch(key);
  const pending = request<T>(readPath);
  readsInFlight.set(key, pending);
  pending.then(
    () => clearReadInFlight(key, pending),
    () => clearReadInFlight(key, pending),
  );
  return pending;
};

const prefetched = new Map<string, Promise<unknown>>();
const readsInFlight = new Map<string, Promise<unknown>>();
const prefetchInFlight = new Map<string, Promise<unknown>>();
const prefetchQueue: Array<{ path: string; key: string }> = [];
const queuedPrefetchKeys = new Set<string>();
const removeQueuedPrefetch = (key: string): void => {
  if (!queuedPrefetchKeys.delete(key)) return;
  const index = prefetchQueue.findIndex((entry) => entry.key === key);
  if (index >= 0) prefetchQueue.splice(index, 1);
};
const startPrefetch = (path: string, key: string): void => {
  const pending = request(path);
  prefetched.set(key, pending);
  prefetchInFlight.set(key, pending);
  pending.then(
    () => finishPrefetch(key, pending),
    () => {
      prefetched.delete(key);
      finishPrefetch(key, pending);
    },
  );
};
const finishPrefetch = (key: string, pending: Promise<unknown>): void => {
  if (prefetchInFlight.get(key) === pending) prefetchInFlight.delete(key);
  startNextPrefetch();
};
const startNextPrefetch = (): void => {
  if (readsInFlight.size > 0 || prefetchInFlight.size > 0) return;
  const next = prefetchQueue.shift();
  if (next === undefined) return;
  queuedPrefetchKeys.delete(next.key);
  const currentPath = withAsOf(next.path);
  const currentKey = prefetchKey(currentPath);
  if (currentKey !== next.key) {
    startNextPrefetch();
    return;
  }
  startPrefetch(currentPath, next.key);
};
const clearReadInFlight = (key: string, pending: Promise<unknown>): void => {
  if (readsInFlight.get(key) === pending) {
    readsInFlight.delete(key);
    startNextPrefetch();
  }
};
type StoreRead = Store & { departments: string | string[] };
let storesReadKey: string | undefined;
let storesReadPromise: Promise<StoreRead[]> | undefined;
const readStores = (): Promise<StoreRead[]> => {
  const key = prefetchKey(withAsOf("stores"));
  if (storesReadKey !== key) {
    storesReadKey = key;
    storesReadPromise = readOnce<StoreRead[]>("stores");
  }
  return storesReadPromise as Promise<StoreRead[]>;
};
const storeViews = async (): Promise<Store[]> =>
  (await readStores()).map((store) => ({
    ...store,
    departments:
      typeof store.departments === "string"
        ? (JSON.parse(store.departments) as string[])
        : store.departments,
  }));
const tenantFromStorage = (): void => {
  if (!selectedTenantId && typeof localStorage !== "undefined") {
    selectedTenantId = localStorage.getItem("selectedTenantId");
  }
};
const prefetchKey = (path: string): string => {
  tenantFromStorage();
  return `${selectedTenantId ?? ""}|${path}`;
};

const request = async <T>(path: string, init?: RequestInit): Promise<T> => {
  tenantFromStorage();
  if (init?.method && init.method !== "GET") {
    prefetched.clear();
    prefetchQueue.length = 0;
    queuedPrefetchKeys.clear();
  }
  const apiPath = `/api/${path}`;
  const headers = new Headers(init?.headers);
  if (selectedTenantId) headers.set("x-tenant-id", selectedTenantId);
  const requestHeaders: Record<string, string> = {};
  headers.forEach((value, key) => {
    requestHeaders[key] = value;
  });
  const requestInit = selectedTenantId
    ? { ...(init ?? {}), headers: requestHeaders }
    : init;
  const response =
    requestInit === undefined
      ? await fetch(apiPath)
      : await fetch(apiPath, requestInit);
  if (!response.ok) {
    if (
      response.status === 401 &&
      apiPath !== "/api/auth/login" &&
      apiPath !== "/api/auth/me"
    ) {
      window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
    }
    const body = await response
      .clone()
      .json()
      .catch(() => ({}));
    throw Object.assign(
      new Error(
        typeof body.error === "string" ? body.error : "通信に失敗しました",
      ),
      { status: response.status, error: body.error },
    );
  }
  return response.status === 204
    ? (undefined as T)
    : (response.clone().json() as Promise<T>);
};

const json = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

export const api = {
  storeProductStock: (storeId: string, productId: string) =>
    request<StoreProductStockView>(
      withAsOf(`stores/${encodeURIComponent(storeId)}/products/${encodeURIComponent(productId)}/stock`),
    ),
  netTrend: (productId: string) =>
    request<NetTrendView>(withAsOf(`products/${encodeURIComponent(productId)}/net-trend`)),
  demandForecast: (productId: string) =>
    request<ProductDemandForecastView>(withAsOf(`products/${productId}/demand-forecast`)),
  updateNetTrendTerm: (productId: string, term: string | null) =>
    request<Product>(`products/${encodeURIComponent(productId)}/net-trend-term`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ term }),
    }),

  login: (userId: string, password: string) =>
    request<AuthUser | { twoFactor: "verify"; challengeToken: string } | { twoFactor: "enroll"; challengeToken: string; secret: string; otpauthUri: string }>("auth/login", json({ userId, password })),
  verifyLogin: (challengeToken: string, code: string) => request<AuthUser>("auth/login/verify", json({ challengeToken, code })),
  enrollLogin: (challengeToken: string, code: string) => request<AuthUser & { recoveryCodes: string[] }>("auth/login/enroll", json({ challengeToken, code })),
  logout: async () => {
    await request("auth/logout", { method: "POST" });
    return {};
  },
  me: () => request<AuthUser>("auth/me"),
  twoFactorStatus: () => request<{ enabled: boolean; recoveryCodesRemaining: number; tenantRequired: boolean }>("two-factor"),
  setupTwoFactor: (password: string) => request<{ secret: string; otpauthUri: string }>("two-factor/setup", json({ password })),
  enableTwoFactor: (code: string) => request<{ recoveryCodes: string[] }>("two-factor/enable", json({ code })),
  disableTwoFactor: (password: string) => request<{ enabled: false }>("two-factor", { ...json({ password }), method: "DELETE" }),
  regenerateRecoveryCodes: (password: string) => request<{ recoveryCodes: string[] }>("two-factor/recovery-codes", json({ password })),
  getTwoFactorRequirement: () => request<{ required: boolean }>("tenant-settings/two-factor"),
  setTwoFactorRequirement: (required: boolean) => request<{ required: boolean }>("tenant-settings/two-factor", { ...json({ required }), method: "PUT" }),
  orgUnits: () => request<OrgUnit[]>("org-units"),
  orgStores: () => request<OrgStore[]>("stores?scope=organization"),
  linkStoreOrgUnit: (storeId: string, orgUnitId: string) =>
    request<{ storeId: string; orgUnitId: string }>(
      `stores/${encodeURIComponent(storeId)}/org-unit`,
      { ...json({ orgUnitId }), method: "PUT" },
    ),
  users: () => request<ManagedUser[]>("users"),
  tenants: () => request<Tenant[]>("tenants"),
  createOrgUnit: (input: { parentId: string; name: string; kind: string }) =>
    request<OrgUnit>("org-units", json(input)),
  renameOrgUnit: (id: string, input: { name: string; kind: string }) =>
    request<OrgUnit>(`org-units/${id}`, { ...json(input), method: "PATCH" }),
  moveOrgUnit: (id: string, parentId: string) =>
    request<OrgUnit>(`org-units/${id}/parent`, {
      ...json({ parentId }),
      method: "PATCH",
    }),
  deleteOrgUnit: (id: string) =>
    request<void>(`org-units/${id}`, { method: "DELETE" }),
  inviteUser: (input: {
    id: string;
    displayName: string;
    initialPassword: string;
    roleId: string;
    orgUnitIds: string[];
  }) =>
    request<ManagedUser & { oneTimePassword?: string }>("users", json(input)),
  updateUser: (
    id: string,
    input: { roleId?: string; orgUnitIds?: string[]; disabled?: boolean },
  ) =>
    request<ManagedUser>(`users/${id}`, {
      ...json(input),
      method: "PATCH",
    }),
  roles: () => request<RoleView[]>("roles"),
  createRole: (input: { name: string; permissions: string[] }) =>
    request<RoleView>("roles", json(input)),
  updateRole: (id: string, input: { name: string; permissions: string[] }) =>
    request<RoleView>(`roles/${id}`, { ...json(input), method: "PUT" }),
  deleteRole: (id: string) =>
    request<void>(`roles/${id}`, { method: "DELETE" }),
  auditLogs: (query: string) => request<AuditLogResponse>(`audit-logs${query}`),
  updateProductPrice: (id: string, price: number) =>
    request<Product>(`products/${id}/price`, {
      ...json({ price }),
      method: "PATCH",
    }),
  updateStoreThreshold: (id: string, department: string, threshold: number) =>
    request<Store>(`stores/${id}/threshold`, {
      ...json({ department, threshold }),
      method: "PATCH",
    }),
  stores: async () => {
    return storeViews();
  },
  products: async (storeId?: string) => {
    const products = await readOnce<Product[]>(
      `products${storeId ? `?storeId=${encodeURIComponent(storeId)}` : ""}`,
    );
    if (!products.some((product) => product.stockByStore)) return products;
    const stores = await readStores();
    const storeNameById = new Map(stores.map((store) => [store.id, store.name]));
    return products.map((product) => ({
      ...product,
      ...(product.stockByStore
        ? {
            stockByStore: product.stockByStore.map((stock) => ({
              ...stock,
              storeName: storeNameById.get(stock.storeId) ?? "",
            })),
          }
        : {}),
    }));
  },
  prefetch: (path: string) => prefetchRead(path),
  prefetchScreen: (screen: string, storeId = "") => {
    const storeQuery = storeId ? `?storeId=${encodeURIComponent(storeId)}` : "";
    const paths =
      screen === "dashboard"
        ? ["dashboard"]
        : screen === "inventory"
          ? ["inventory"]
          : screen === "alerts"
            ? [`alerts${storeQuery}`, `alerts/summary${storeQuery}`, `products${storeQuery}`, "stores"]
            : screen === "products"
              ? [`products${storeQuery}`, "stores"]
              : [];
    for (const path of paths) prefetchRead(path);
  },
  amountOutlook: (storeId?: string) =>
    readOnce<AmountOutlookRow[]>(
      `amount-outlook${storeId ? `?storeId=${encodeURIComponent(storeId)}` : ""}`,
    ),
  productAmountOutlook: (productId: string) =>
    readOnce<ProductAmountOutlook>(
      `products/${encodeURIComponent(productId)}/amount-outlook`,
    ),
  dashboard: () => readOnce<DashboardView>("dashboard"),
  inventory: () => readOnce<InventoryRow[]>("inventory"),
  alerts: (storeId?: string) =>
    readOnce<AlertView[]>(
      `alerts${storeId ? `?storeId=${encodeURIComponent(storeId)}` : ""}`,
    ),
  alertSummary: (storeId?: string) =>
    readOnce<{
      sellThroughRate: number | null;
      crossRatio: number | null;
      productsWithoutCostCount: number;
    }>(
      `alerts/summary${storeId ? `?storeId=${encodeURIComponent(storeId)}` : ""}`,
    ),
  orders: () => request<Order[]>(withAsOf("orders")),
  vouchers: () => request<Voucher[]>(withAsOf("vouchers")),
  createVoucher: (
    input: Omit<Voucher, "id" | "status"> & { storeId: string },
  ) => request<Voucher>("vouchers", json(input)),
  uploadVoucherFile: (id: string, file: File) =>
    request<{ ok: boolean }>(`vouchers/${id}/file`, {
      method: "POST",
      headers: { "content-type": file.type },
      body: file,
    }),
  matchVoucher: (id: string, orderId: string) =>
    request<Voucher>(`vouchers/${id}/match`, {
      ...json({ orderId }),
      method: "PATCH",
    }),
  confirmVoucher: (id: string) =>
    request<Voucher>(`vouchers/${id}/confirm`, { method: "POST" }),
  updateAlert: (id: string, status: Alert["status"]) =>
    request<Alert>(`alerts/${id}`, { ...json({ status }), method: "PATCH" }),
  createOrderFromAlert: (id: string) =>
    request<Order>(`alerts/${id}/order`, { method: "POST" }),
  transitionOrder: (id: string, to: Order["status"]) =>
    request<Order>(`orders/${id}/transition`, json({ to })),
  importCsv: (
    kind: string,
    csv: string,
    mapping: Record<string, number | string>,
  ) =>
    request<{
      inserted: number;
      duplicates: number;
      rejected: { line: number; reason: string }[];
    }>(
      "imports",
      json({ kind, csv, mapping }),
    ),
};
