export type ScreenName =
  | "dashboard"
  | "alerts"
  | "inventory"
  | "products"
  | "stores"
  | "orders"
  | "vouchers"
  | "import"
  | "org"
  | "users"
  | "roles"
  | "account"
  | "security"
  | "audit-logs";
export type StoreProductRoute = { screen: "store-product"; storeId: string; productId: string; id?: never; tab?: never; filters?: Record<string, string> };
export type SortDirection = "asc" | "desc";

export type AppRoute = { screen: ScreenName; id: string | null; tab: string | null; filters: Record<string, string> } | StoreProductRoute;

export const sortState = (
  filters: Record<string, string>,
  defaultKey: string,
  defaultDirection: SortDirection = "asc",
): { key: string; direction: SortDirection } => ({
  key: filters.sort ?? defaultKey,
  direction: filters.sort
    ? filters.direction === "desc"
      ? "desc"
      : "asc"
    : defaultDirection,
});

export const nextSortFilters = (
  filters: Record<string, string>,
  key: string,
  currentKey: string,
  currentDirection: SortDirection,
): Record<string, string> => {
  const direction: SortDirection =
    key === currentKey ? (currentDirection === "asc" ? "desc" : "asc") : "asc";
  return { ...filters, sort: key, direction };
};

export const validSortKey = <T extends string>(
  value: string,
  allowed: readonly T[],
  fallback: T,
): T => allowed.find((key) => key === value) ?? fallback;

export const filterEntries = (
  filters: Record<string, string>,
  keys: readonly string[],
): Array<{ key: string; value: string }> =>
  keys.flatMap((key) => (filters[key] ? [{ key, value: filters[key] }] : []));

const screens: ScreenName[] = [
  "dashboard",
  "alerts",
  "inventory",
  "products",
  "stores",
  "orders",
  "vouchers",
  "import",
  "org",
  "users",
  "roles",
  "account",
  "security",
  "audit-logs",
];

export const isKnownScreenHash = (hash: string): boolean => {
  const source = hash.startsWith("#") ? hash.slice(1) : hash;
  const [path] = source.split("?");
  const first = path.split("/").filter(Boolean)[0];
  return first === undefined || screens.includes(first as ScreenName);
};

export const canonicalHash = (hash: string): string =>
  isKnownScreenHash(hash) ? hash : "#/dashboard";

export const parseRoute = (hash: string): AppRoute | StoreProductRoute => {
  const source = hash.startsWith("#") ? hash.slice(1) : hash;
  const [path, query = ""] = source.split("?");
  const segments = path.split("/").filter(Boolean);
  if (segments[0] === "stores" && segments[2] === "products" && segments[3]) {
    const filters: Record<string, string> = {};
    new URLSearchParams(query).forEach((value, key) => { filters[key] = value; });
    return { screen: "store-product", storeId: decodeURIComponent(segments[1]!), productId: decodeURIComponent(segments[3]!), ...(Object.keys(filters).length ? { filters } : {}) } as StoreProductRoute;
  }
  const screen = screens.includes(segments[0] as ScreenName)
    ? (segments[0] as ScreenName)
    : "dashboard";
  if (screen === "dashboard" && segments[0] !== "dashboard")
    return { screen, id: null, tab: null, filters: {} };
  const params = new URLSearchParams(query);
  const tab = params.get("tab");
  const filters: Record<string, string> = {};
  params.forEach((value, key) => {
    if (key !== "tab") filters[key] = value;
  });
  return { screen, id: segments[1] ?? null, tab, filters };
};

export const buildStoreProductRoute = (storeId: string, productId: string, filters: Record<string, string> = {}): string => buildRoute({ screen: "store-product", storeId, productId, filters });

export const buildRoute = (route: AppRoute): string => {
  if (route.screen === "store-product") {
    const query = Object.keys(route.filters ?? {})
      .sort()
      .map((key) => `${encodeURIComponent(key)}=${encodeURIComponent(route.filters?.[key] ?? "")}`)
      .join("&");
    const path = `#/stores/${encodeURIComponent(route.storeId)}/products/${encodeURIComponent(route.productId)}`;
    return query ? `${path}?${query}` : path;
  }
  const path = `#/${route.screen}${route.id ? `/${encodeURIComponent(route.id)}` : ""}`;
  const values: Record<string, string> = {
    ...route.filters,
    ...(route.tab ? { tab: route.tab } : {}),
  };
  const query = Object.keys(values)
    .sort()
    .map(
      (key) => `${encodeURIComponent(key)}=${encodeURIComponent(values[key])}`,
    )
    .join("&");
  return query ? `${path}?${query}` : path;
};
