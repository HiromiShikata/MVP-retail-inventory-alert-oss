import { useEffect, useState, type JSX } from "react";
import {
  Bell,
  Boxes,
  FileText,
  ShoppingCart,
  Upload,
  Network,
  UsersRound,
  LayoutDashboard,
  Warehouse,
  ShieldCheck,
} from "lucide-react";
import { api, type AuthUser } from "./api/client";
import { setSelectedAsOf } from "./api/timePoint";
import { Select } from "./components/ui/select";
import { TimePointSelect } from "./components/TimePointSelect";
import { buildRoute, canonicalHash, parseRoute, type AppRoute } from "./domain/route";
import { shiftPeriod, timePointFromParam, timePointOptions } from "./domain/timePoint";
import type { Store } from "./server/domain/types";
import Dashboard from "./dashboard";
import Alerts from "./alerts";
import Inventory from "./inventory";
import Products from "./products";
import Stores from "./stores";
import Orders from "./orders";
import Vouchers from "./vouchers";
import Import from "./import";
import Org from "./org";
import Users from "./users";
import StoreProduct from "./store-product";
import Tenant from "./tenant";
import Roles from "./roles";
import { AccountScreen } from "./account";
import { SecurityScreen } from "./security";
import AuditLogs from "./audit-logs";

const nav = [
  { label: "ダッシュボード", screen: "dashboard", icon: LayoutDashboard },
  { label: "アラート", screen: "alerts", icon: Bell },
  { label: "在庫", screen: "inventory", icon: Warehouse },
  { label: "商品", screen: "products", icon: Boxes },
  { label: "発注", screen: "orders", icon: ShoppingCart },
  { label: "帳票", screen: "vouchers", icon: FileText },
  { label: "取り込み", screen: "import", icon: Upload },
];
const settingsNav = [
  { label: "組織", screen: "org", icon: Network },
  { label: "利用者", screen: "users", icon: UsersRound },
  { label: "ロール", screen: "roles", icon: ShieldCheck },
  { label: "監査ログ", screen: "audit-logs", icon: ShieldCheck },
];
const prefetchedScreenPaths = ["dashboard", "products", "alerts", "inventory"];
const timePointChoices = (() => {
  const now = new Date();
  const currentPeriod = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, "0")}`;
  return timePointOptions("2015-01", shiftPeriod(currentPeriod, -1));
})();
const tenantScopedScreens = [
  "dashboard",
  "alerts",
  "inventory",
  "products",
  "stores",
];
const permissionForScreen: Record<string, string | undefined> = {
  import: "data-import",
  org: "organization-management",
  users: "user-management",
  roles: "role-management",
  "audit-logs": "audit-log-viewing",
};
const screens: Record<
  string,
  ({
    storeId,
    productId,
  }: {
    storeId: string;
    productId?: string;
    timePointEnabled?: boolean;
    importPurchaseEnabled?: boolean;
    demandForecastEnabled?: boolean;
  }) => JSX.Element | null
> = {
  dashboard: Dashboard,
  alerts: Alerts,
  inventory: Inventory,
  products: Products,
  stores: Stores,
  orders: Orders,
  vouchers: Vouchers,
  import: Import,
  org: Org,
  users: Users,
  roles: Roles,
  account: AccountScreen,
  security: SecurityScreen,
  "audit-logs": AuditLogs,
  "store-product": ({
    storeId,
    productId,
  }: {
    storeId: string;
    productId?: string;
  }) => <StoreProduct storeId={storeId} productId={productId!} />,
};

const canAccessTwoFactorScreen = (
  screen: AppRoute["screen"],
  authUser: AuthUser | null,
): boolean => {
  if (screen === "account") return authUser?.twoFactorAvailable === true;
  if (screen === "security") {
    return authUser?.twoFactorAvailable === true &&
      (authUser.roleId === "owner" || authUser.roleId === "super-admin");
  }
  if (screen === "audit-logs") return authUser?.auditLogAvailable === true && authUser.permissions?.includes("audit-log-viewing") === true;
  return true;
};

export function App({
  onLogout,
  initialAuthUser,
}: { onLogout?: () => void; initialAuthUser?: AuthUser | null } = {}) {
  const [route, setRoute] = useState<AppRoute>(() => parseRoute(location.hash));
  const [stores, setStores] = useState<Store[]>([]);
  const [authUser, setAuthUser] = useState<AuthUser | null>(initialAuthUser ?? null);
  const [authResolved, setAuthResolved] = useState(initialAuthUser !== undefined);
  const [selectedTenantId, setSelectedTenantId] = useState(
    () =>
      (typeof localStorage !== "undefined" &&
        localStorage.getItem("selectedTenantId")) ||
      "",
  );
  const permissions = authUser?.permissions ?? [];
  const isSuperuser =
    permissions.includes("tenant-switching");
  const canLoadTenantData =
    authUser !== null && (!isSuperuser || selectedTenantId !== "");

  useEffect(() => {
    const normalizeHash = () => {
      const canonical = canonicalHash(location.hash);
      const parsedRoute = parseRoute(canonical);
      const isTwoFactorScreen =
        parsedRoute.screen === "account" || parsedRoute.screen === "security";
      const hash = !authResolved && isTwoFactorScreen
        ? canonical
        : canAccessTwoFactorScreen(parsedRoute.screen, authUser)
        ? canonical
        : isTwoFactorScreen
          ? "#/dashboard"
          : canonical;
      if (hash !== location.hash) history.replaceState(null, "", hash);
      setRoute(parseRoute(hash));
    };
    normalizeHash();
    addEventListener("hashchange", normalizeHash);
    return () => removeEventListener("hashchange", normalizeHash);
  }, [authResolved, authUser]);

  useEffect(() => {
    if (!initialAuthUser && api.me) {
      api.me().then((user) => {
        setAuthUser(user);
        setAuthResolved(true);
      });
    }
  }, [initialAuthUser]);

  useEffect(() => {
    if (!canLoadTenantData) return;
    let current = true;
    api.stores().then((nextStores) => {
      if (current) setStores(nextStores);
    });
    return () => {
      current = false;
    };
  }, [canLoadTenantData, selectedTenantId]);

  useEffect(() => {
    if (!canLoadTenantData) return;
    if (api.prefetch) for (const path of prefetchedScreenPaths) api.prefetch(path);
  }, [canLoadTenantData, selectedTenantId]);

  const timePointEnabled = authUser?.timePointEnabled === true;
  const importPurchaseEnabled = authUser?.importPurchaseEnabled === true;
  const demandForecastEnabled = authUser?.demandForecastEnabled === true;
  const asOf = timePointEnabled && "filters" in route && route.filters ? timePointFromParam(route.filters.asOf) : null;
  setSelectedAsOf(asOf);
  const go = (screen: string) => {
    window.history.pushState({}, "", `#/${screen}${asOf ? `?asOf=${asOf}` : ""}`);
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  };
  const changeTimePoint = (value: string) => {
    const filters = { ...route.filters };
    if (value) filters.asOf = value;
    else delete filters.asOf;
    const nextRoute = route.screen === "store-product"
      ? { ...route, filters }
      : { screen: route.screen, id: route.id, tab: route.tab, filters };
    window.history.pushState({}, "", buildRoute(nextRoute));
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  };
  const canSee = (screen: string) =>
    !permissionForScreen[screen] ||
    permissions.includes(permissionForScreen[screen]!);
  const visibleNav = nav.filter((item) => canSee(item.screen));
  const visibleSettings = settingsNav.filter((item) => canSee(item.screen) && (item.screen !== "audit-logs" || authUser?.auditLogAvailable === true));
  const canSeeTwoFactor = authUser?.twoFactorAvailable === true;
  const canManageTwoFactorRequirement =
    canSeeTwoFactor &&
    (authUser?.roleId === "owner" || authUser?.roleId === "super-admin");
  const twoFactorSettings = canManageTwoFactorRequirement
    ? [{ label: "セキュリティ", screen: "security", icon: ShieldCheck }]
    : [];
  const allowedTwoFactorScreen =
    (canSeeTwoFactor || (route.screen === "audit-logs" && canAccessTwoFactorScreen(route.screen, authUser))) &&
    (route.screen === "account" ||
      (route.screen === "security" && canManageTwoFactorRequirement) ||
      route.screen === "audit-logs");
  const Screen = allowedTwoFactorScreen && canAccessTwoFactorScreen(route.screen, authUser) ? screens[route.screen] ?? Dashboard : ((route.screen === "account" || route.screen === "security" || route.screen === "audit-logs") ? Dashboard : screens[route.screen] ?? Dashboard);
  const storeId =
    "storeId" in route ? route.storeId : (route.filters.store ?? "");
  const tenantScoped = tenantScopedScreens.includes(route.screen);
  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="flex min-h-16 flex-wrap items-center gap-4 border-b border-border px-5 py-3 md:px-6">
        <h1 className="mr-auto whitespace-nowrap text-lg font-semibold">
          {authUser?.tenantName ?? ""}
        </h1>
        {isSuperuser && <Tenant onTenantChange={setSelectedTenantId} />}
        {timePointEnabled && (
          <TimePointSelect
            value={asOf ?? ""}
            choices={
              asOf && !timePointChoices.includes(asOf)
                ? [asOf, ...timePointChoices].sort((left, right) => right.localeCompare(left))
                : timePointChoices
            }
            onChange={changeTimePoint}
          />
        )}
        <Select
          aria-label="店舗"
          className="w-full min-w-0 shrink-0 whitespace-nowrap md:w-auto md:min-w-[17rem]"
          value={storeId}
          onChange={(event) => {
            window.history.pushState(
              {},
              "",
              `#/${route.screen}?store=${encodeURIComponent(event.target.value)}${asOf ? `&asOf=${asOf}` : ""}`,
            );
            window.dispatchEvent(new HashChangeEvent("hashchange"));
          }}
        >
          <option value="">全店</option>
          {stores.map((store) => (
            <option key={store.id} value={store.id}>
              {store.name}
            </option>
          ))}
        </Select>
        {canSeeTwoFactor && <button onClick={() => go("account")} className="rounded-md bg-secondary px-3 py-2 text-sm text-secondary-foreground">アカウント</button>}
        {onLogout && (
          <button
            onClick={onLogout}
            className="rounded-md bg-secondary px-3 py-2 text-sm text-secondary-foreground"
          >
            ログアウト
          </button>
        )}
      </header>
      <div className="flex min-h-[calc(100vh-4rem)]">
        <nav
          aria-label="メニュー"
          className="hidden w-56 shrink-0 border-r border-border bg-white p-3 md:block"
        >
          {visibleNav.map(({ label, screen, icon: Icon }) => (
            <button
              key={screen}
              onClick={() => go(screen)}
              aria-current={route.screen === screen ? "page" : undefined}
              className={`flex w-full items-center gap-3 rounded-md px-3 py-2 text-left hover:bg-accent ${route.screen === screen ? "bg-accent font-medium" : ""}`}
            >
              <Icon size={18} />
              {label}
            </button>
          ))}
          {(visibleSettings.length > 0 || twoFactorSettings.length > 0) && (
            <div role="group" aria-label="設定" className="mt-4">
              <p className="px-3 pb-1 text-xs text-muted-foreground">設定</p>
              {[...visibleSettings, ...twoFactorSettings].map(({ label, screen, icon: Icon }) => (
                <button
                  key={screen}
                  onClick={() => go(screen)}
                  aria-current={route.screen === screen ? "page" : undefined}
                  className={`flex w-full items-center gap-3 rounded-md px-3 py-2 text-left hover:bg-accent ${route.screen === screen ? "bg-accent font-medium" : ""}`}
                >
                  <Icon size={18} />
                  {label}
                </button>
              ))}
            </div>
          )}
        </nav>
        <main className="min-w-0 flex-1 p-4 md:p-8">
          <div
            aria-hidden={["org", "users"].includes(route.screen)}
            className="mb-6 flex flex-wrap gap-1 md:hidden"
          >
            {[...visibleNav, ...visibleSettings].map(({ label, screen }) => (
              <button
                key={screen}
                onClick={() => go(screen)}
                aria-current={route.screen === screen ? "page" : undefined}
                className={`shrink-0 rounded-md px-3 py-2 text-sm ${route.screen === screen ? "bg-primary text-primary-foreground" : "bg-secondary text-secondary-foreground"}`}
              >
                {label}
              </button>
            ))}
          </div>
          {tenantScoped && authUser === null ? null : tenantScoped &&
            !canLoadTenantData ? (
            <p role="status" className="text-muted-foreground">
              テナントを選択してください
            </p>
          ) : route.screen === "store-product" ? (
            <Screen
              key={`${selectedTenantId}|${asOf ?? ""}`}
              storeId={route.storeId}
              productId={route.productId}
              timePointEnabled={timePointEnabled}
            />
          ) : (
            <Screen key={`${selectedTenantId}|${asOf ?? ""}`} storeId={storeId} timePointEnabled={timePointEnabled} importPurchaseEnabled={importPurchaseEnabled} demandForecastEnabled={demandForecastEnabled} />
          )}
        </main>
      </div>
    </div>
  );
}
