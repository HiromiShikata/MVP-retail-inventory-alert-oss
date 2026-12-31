import { describe, expect, it } from "vitest";
import { buildRoute, canonicalHash, filterEntries, nextSortFilters, parseRoute, validSortKey, type AppRoute } from "./route";

describe("parseRoute", () => {
  it("parses routes and filters", () => {
    const cases = [
      { hash: "#/alerts", expected: { screen: "alerts", id: null, tab: null, filters: {} } },
      { hash: "#/products/P-001?tab=stores&kind=shortage-risk", expected: { screen: "products", id: "P-001", tab: "stores", filters: { kind: "shortage-risk" } } },
      { hash: "#/orders/O-1?status=未対応", expected: { screen: "orders", id: "O-1", tab: null, filters: { status: "未対応" } } }
      ,{ hash: "#/audit-logs?actorUserId=actor-1&from=2026-12-20", expected: { screen: "audit-logs", id: null, tab: null, filters: { actorUserId: "actor-1", from: "2026-12-20" } } }
      ,{ hash: "#/roles/custom", expected: { screen: "roles", id: "custom", tab: null, filters: {} } }
    ] satisfies Array<{ hash: string; expected: AppRoute }>;

    for (const testCase of cases) {
      expect(parseRoute(testCase.hash)).toEqual(testCase.expected);
    }
  });

  it("falls back to the dashboard for unknown and empty screens", () => {
    expect(parseRoute("#/unknown")).toEqual({ screen: "dashboard", id: null, tab: null, filters: {} });
    expect(parseRoute("")).toEqual({ screen: "dashboard", id: null, tab: null, filters: {} });
  });
});

describe("buildRoute", () => {
  it("builds routes with sorted filters", () => {
    const cases: Array<{ route: AppRoute; expected: string }> = [
      { route: { screen: "alerts", id: null, tab: null, filters: {} }, expected: "#/alerts" },
      { route: { screen: "products", id: "P-001", tab: "stores", filters: { kind: "shortage-risk", store: "サンプル市" } }, expected: "#/products/P-001?kind=shortage-risk&store=%E3%82%B5%E3%83%B3%E3%83%97%E3%83%AB%E5%B8%82&tab=stores" },
      { route: { screen: "vouchers", id: null, tab: null, filters: { status: "未対応" } }, expected: "#/vouchers?status=%E6%9C%AA%E5%AF%BE%E5%BF%9C" }
      ,{ route: { screen: "audit-logs", id: null, tab: null, filters: { to: "2026-12-21", kind: "user" } }, expected: "#/audit-logs?kind=user&to=2026-12-21" }
    ];

    for (const testCase of cases) {
      expect(buildRoute(testCase.route)).toBe(testCase.expected);
    }
  });
});

describe("route round trips", () => {
  it("preserves each route", () => {
    const routes: AppRoute[] = [
      { screen: "alerts", id: null, tab: null, filters: {} },
      { screen: "products", id: "P-001", tab: "stores", filters: { kind: "shortage-risk" } },
      { screen: "orders", id: "O-002", tab: null, filters: { status: "未対応", store: "サンプル市" } },
      { screen: "orders", id: null, tab: null, filters: { ids: "O-001,O-002", sort: "amount", direction: "asc" } },
      { screen: "alerts", id: null, tab: null, filters: { ids: "A-001,A-002", sort: "days", direction: "desc" } }
    ];

    for (const route of routes) {
      expect(parseRoute(buildRoute(route))).toEqual(route);
    }
  });
});

describe("sort filters", () => {
  it("round-trips sort key and direction in the hash", () => {
    const route: AppRoute = { screen: "stores", id: null, tab: null, filters: { sort: "alerts", direction: "desc" } };
    expect(parseRoute(buildRoute(route))).toEqual(route);
  });

  it("builds the URL state after a sort header click", () => {
    const route: AppRoute = { screen: "alerts", id: null, tab: null, filters: {} };
    const next = { ...route, filters: nextSortFilters(route.filters, "stock", "days", "asc") };
    expect(buildRoute(next)).toBe("#/alerts?direction=asc&sort=stock");
  });

  it("toggles the displayed direction of the default column", () => {
    expect(nextSortFilters({}, "days", "days", "asc")).toEqual({ sort: "days", direction: "desc" });
  });

  it("starts ascending on a non-default column", () => {
    expect(nextSortFilters({}, "stock", "days", "asc")).toEqual({ sort: "stock", direction: "asc" });
  });

  it("toggles a URL sort direction on the same column", () => {
    expect(nextSortFilters({ sort: "stock", direction: "desc" }, "stock", "stock", "desc")).toEqual({ sort: "stock", direction: "asc" });
  });

  it("starts ascending when order or voucher default column is clicked first", () => {
    expect(nextSortFilters({}, "createdAt", "createdAt", "desc")).toEqual({ sort: "createdAt", direction: "asc" });
    expect(nextSortFilters({}, "receivedAt", "receivedAt", "desc")).toEqual({ sort: "receivedAt", direction: "asc" });
  });

  it("excludes sort direction and selection from filter chips", () => {
    expect(filterEntries({ status: "未対応", sort: "days", direction: "asc", ids: "A-1" }, ["status", "kind", "view"])).toEqual([{ key: "status", value: "未対応" }]);
  });

  it("uses fixed alert and product chip keys", () => {
    expect(filterEntries({ status: "未対応", sort: "days", ids: "A-1" }, ["kind", "status", "view"])).toEqual([{ key: "status", value: "未対応" }]);
    expect(filterEntries({ store: "S-1", direction: "desc" }, ["store", "department"])).toEqual([{ key: "store", value: "S-1" }]);
  });

  it("falls back to a list default for an unknown URL sort", () => {
    expect(validSortKey("ids", ["name", "price"] as const, "name")).toBe("name");
  });

});

describe("canonicalHash", () => {
  it("replaces a hash whose first segment is not a screen with the dashboard, and keeps known screens", () => {
    const cases = [
      { hash: "#/overview", expected: "#/dashboard" },
      { hash: "#/overview?tab=x", expected: "#/dashboard" },
      { hash: "#/dashboard", expected: "#/dashboard" },
      { hash: "#/alerts?tab=inventory", expected: "#/alerts?tab=inventory" },
      { hash: "#/stores/S-1/products/P-1", expected: "#/stores/S-1/products/P-1" },
      { hash: "", expected: "" },
    ];
    for (const testCase of cases) {
      expect(canonicalHash(testCase.hash), testCase.hash).toBe(testCase.expected);
    }
  });
});
