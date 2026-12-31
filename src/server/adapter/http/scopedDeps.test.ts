/** @vitest-environment node */
import { describe, expect, it, vi } from "vitest";
import { MemoryDeps } from "../memory";
import { handleApi } from "./router";
import { scopeDeps } from "./scopedDeps";
import type { AccessContext } from "../../usecases/accessContext";

const request = (path: string, init?: RequestInit) => new Request(`https://test.local${path}`, init);
const placement = {
  storeNodeIds: new Map([["S-X", "X"], ["S-Y", "Y"]]),
  departmentNodeIds: new Map([
    ["S-X", new Map([["stationery", "X1"]])],
    ["S-Y", new Map([["stationery", "Y1"]])],
  ]),
};
const access = (permissions: AccessContext["permissions"] = [ "data-import", "organization-management"]): AccessContext => ({
  user: { id: "user", displayName: "User", roleId: "scoped-admin", roleName: "Scoped admin" },
  permissions,
  tenantId: "A",
  visibleNodeIds: new Set(["X", "X1"]),
  placement,
});
const product = (id: string, department = "stationery") => ({ id, name: id, code: id, jan: id, department, condition: "new", price: 100, leadTimeDays: 1, safetyStock: 1, targetStock: 1 } as const);

const departmentScopedSeeded = () => {
  const deps = new MemoryDeps("A");
  deps.storesData.push({ id: "S-X", name: "X store", departments: ["本・コミック", "文具"] });
  deps.productsData.push(
    product("P-BOOK", "book"),
    product("P-DISPLAY", "本・コミック"),
    product("P-MAGAZINE", "magazine"),
    product("P-STATIONERY", "stationery"),
  );
  deps.stocks.push(
    { storeId: "S-X", productId: "P-BOOK", onHand: 1, inTransit: 0, onOrder: 0, asOf: "2026-12-20" },
    { storeId: "S-X", productId: "P-DISPLAY", onHand: 1, inTransit: 0, onOrder: 0, asOf: "2026-12-20" },
    { storeId: "S-X", productId: "P-MAGAZINE", onHand: 1, inTransit: 0, onOrder: 0, asOf: "2026-12-20" },
    { storeId: "S-X", productId: "P-STATIONERY", onHand: 1, inTransit: 0, onOrder: 0, asOf: "2026-12-20" },
  );
  deps.alertsData.push(
    { id: "A-BOOK", kind: "shortage-risk", productId: "P-BOOK", storeId: "S-X", status: "未対応", createdAt: "2026-12-20" },
    { id: "A-DISPLAY", kind: "shortage-risk", productId: "P-DISPLAY", storeId: "S-X", status: "未対応", createdAt: "2026-12-20" },
    { id: "A-MAGAZINE", kind: "shortage-risk", productId: "P-MAGAZINE", storeId: "S-X", status: "未対応", createdAt: "2026-12-20" },
    { id: "A-STATIONERY", kind: "shortage-risk", productId: "P-STATIONERY", storeId: "S-X", status: "未対応", createdAt: "2026-12-20" },
  );
  return deps;
};

const seeded = () => {
  const deps = new MemoryDeps("A");
  deps.storesData.push({ id: "S-X", name: "X store", departments: ["stationery"] }, { id: "S-Y", name: "Y store", departments: ["stationery"] });
  deps.productsData.push(product("P-X"), product("P-Y"));
  deps.stocks.push({ storeId: "S-X", productId: "P-X", onHand: 1, inTransit: 0, onOrder: 0, asOf: "2026-12-20" }, { storeId: "S-Y", productId: "P-Y", onHand: 1, inTransit: 0, onOrder: 0, asOf: "2026-12-20" });
  deps.alertsData.push({ id: "A-X", kind: "shortage-risk", productId: "P-X", storeId: "S-X", status: "未対応", createdAt: "2026-12-20" }, { id: "A-Y", kind: "shortage-risk", productId: "P-Y", storeId: "S-Y", status: "未対応", createdAt: "2026-12-20" });
  deps.ordersData.push({ id: "O-X", storeId: "S-X", status: "提案", supplier: "supplier", createdAt: "2026-12-20", lines: [{ productId: "P-X", quantity: 1, unitPrice: 100 }] }, { id: "O-Y", storeId: "S-Y", status: "提案", supplier: "supplier", createdAt: "2026-12-20", lines: [{ productId: "P-Y", quantity: 1, unitPrice: 100 }] });
  deps.vouchersData.push({ id: "V-X", supplier: "supplier", type: "請求書", date: "2026-12-20", total: 100, status: "読取済み", storeId: "S-X", lines: [] }, { id: "V-Y", supplier: "supplier", type: "請求書", date: "2026-12-20", total: 100, status: "読取済み", storeId: "S-Y", lines: [] });
  return deps;
};

describe("scoped data dependencies", () => {
  it("shows all book department product aliases only to a book-department user", async () => {
    const deps = scopeDeps(departmentScopedSeeded(), {
      ...access(),
      visibleNodeIds: new Set(["X1"]),
      placement: {
        storeNodeIds: new Map([["S-X", "X"]]),
        departmentNodeIds: new Map([["S-X", new Map([["book", "X1"], ["stationery", "X2"]])]]),
      },
    });
    const [products, stocks, alerts, stores] = await Promise.all([
      deps.products.list(),
      deps.stock.list(),
      deps.alerts.list("S-X"),
      deps.stores.list(),
    ]);
    expect(products.map((value) => value.id)).toEqual(["P-BOOK", "P-DISPLAY", "P-MAGAZINE"]);
    expect(stocks.map((value) => value.productId)).toEqual(["P-BOOK", "P-DISPLAY", "P-MAGAZINE"]);
    expect(alerts.map((value) => value.id)).toEqual(["A-BOOK", "A-DISPLAY", "A-MAGAZINE"]);
    expect(stores).toEqual([{ id: "S-X", name: "X store", departments: ["本・コミック"], unhandledAlertCount: 3 }]);
  });

  it("keeps all departments and counts for a store-level affiliation", async () => {
    const deps = scopeDeps(departmentScopedSeeded(), {
      ...access(),
      visibleNodeIds: new Set(["X"]),
      placement: {
        storeNodeIds: new Map([["S-X", "X"]]),
        departmentNodeIds: new Map([["S-X", new Map([["book", "X1"], ["stationery", "X2"]])]]),
      },
    });
    const stores = await deps.stores.list();
    expect(stores).toEqual([{ id: "S-X", name: "X store", departments: ["本・コミック", "文具"], unhandledAlertCount: 4 }]);
  });

  it("returns the same scoped store details from GET as from the store list", async () => {
    const deps = departmentScopedSeeded();
    deps.storesData[0].departmentDetails = [
      { key: "book", name: "本・コミック", newStockDays: 48, usedStockDays: null },
      { key: "stationery", name: "文具", newStockDays: 90, usedStockDays: null },
    ];
    deps.storesData[0].stockDaysMedian = 69;
    const bookAccess = {
      ...access(),
      visibleNodeIds: new Set(["X1"]),
      placement: {
        storeNodeIds: new Map([["S-X", "X"]]),
        departmentNodeIds: new Map([["S-X", new Map([["book", "X1"], ["stationery", "X2"]])]]),
      },
    };
    const scoped = scopeDeps(deps, bookAccess);
    const listed = (await scoped.stores.list())[0];
    const detailResponse = await handleApi(request("/api/stores/S-X"), scoped);
    expect(detailResponse.status).toBe(200);
    expect(await detailResponse.json()).toEqual(listed);

    const storeScoped = scopeDeps(deps, {
      ...bookAccess,
      visibleNodeIds: new Set(["X"]),
    });
    const storeListed = (await storeScoped.stores.list())[0];
    const storeDetailResponse = await handleApi(request("/api/stores/S-X"), storeScoped);
    expect(storeDetailResponse.status).toBe(200);
    expect(await storeDetailResponse.json()).toEqual(storeListed);
  });

  it("case 13: lists only data inside the affiliated branch", async () => {
    const deps = scopeDeps(seeded(), access());
    const [stores, products, alerts, orders, vouchers] = await Promise.all([
      deps.stores.list(), deps.products.list(), deps.alerts.list(), deps.orders.list(), deps.vouchers.list(),
    ]);
    expect(stores.map(value => value.id)).toEqual(["S-X"]);
    expect(products.map(value => value.id)).toEqual(["P-X"]);
    expect(alerts.map(value => value.id)).toEqual(["A-X"]);
    expect(orders.map(value => value.id)).toEqual(["O-X"]);
    expect(vouchers.map(value => value.id)).toEqual(["V-X"]);
  });

  const voucherVisibilitySeeded = () => {
    const deps = seeded();
    deps.vouchersData.push(
      { id: "V-STORE-X", supplier: "supplier", type: "請求書", date: "2026-12-20", total: 100, status: "読取済み", storeId: "S-X", lines: [] },
      { id: "V-ORDER-X", supplier: "supplier", type: "請求書", date: "2026-12-20", total: 100, status: "読取済み", orderId: "O-X", lines: [] },
      { id: "V-NONE", supplier: "supplier", type: "請求書", date: "2026-12-20", total: 100, status: "読取済み", lines: [] },
      { id: "V-STORE-Y", supplier: "supplier", type: "請求書", date: "2026-12-20", total: 100, status: "読取済み", storeId: "S-Y", lines: [] },
      { id: "V-ORDER-Y", supplier: "supplier", type: "請求書", date: "2026-12-20", total: 100, status: "読取済み", orderId: "O-Y", lines: [] },
      { id: "V-ORPHAN", supplier: "supplier", type: "請求書", date: "2026-12-20", total: 100, status: "読取済み", orderId: "O-MISSING", lines: [] },
    );
    return deps;
  };

  it.each([
    { name: "all-access", visibleNodeIds: ["X", "X1", "Y", "Y1"], expected: ["V-X", "V-Y", "V-STORE-X", "V-ORDER-X", "V-STORE-Y", "V-ORDER-Y"] },
    { name: "restricted", visibleNodeIds: ["X", "X1"], expected: ["V-X", "V-STORE-X", "V-ORDER-X"] },
  ])("lists vouchers for $name without individual order reads", async ({ visibleNodeIds, expected }) => {
    const base = voucherVisibilitySeeded();
    const ordersList = vi.spyOn(base.orders, "list");
    const ordersGet = vi.spyOn(base.orders, "get");
    const scoped = scopeDeps(base, { ...access(), visibleNodeIds: new Set(visibleNodeIds) });

    const vouchers = await scoped.vouchers.list();

    expect(vouchers.map((voucher) => voucher.id)).toEqual(expected);
    expect(ordersGet).not.toHaveBeenCalled();
    expect(ordersList).toHaveBeenCalledTimes(1);
  });

  it.each([
    { name: "all-access", visibleNodeIds: ["X", "X1", "Y", "Y1"], visibleY: true },
    { name: "restricted", visibleNodeIds: ["X", "X1"], visibleY: false },
  ])("keeps voucher get visibility for $name", async ({ visibleNodeIds, visibleY }) => {
    const scoped = scopeDeps(voucherVisibilitySeeded(), { ...access(), visibleNodeIds: new Set(visibleNodeIds) });

    expect(await scoped.vouchers.get("V-STORE-X")).toEqual(expect.objectContaining({ id: "V-STORE-X" }));
    expect(await scoped.vouchers.get("V-ORDER-X")).toEqual(expect.objectContaining({ id: "V-ORDER-X" }));
    await expect(scoped.vouchers.get("V-NONE")).rejects.toThrow();
    if (visibleY) {
      expect(await scoped.vouchers.get("V-STORE-Y")).toEqual(expect.objectContaining({ id: "V-STORE-Y" }));
      expect(await scoped.vouchers.get("V-ORDER-Y")).toEqual(expect.objectContaining({ id: "V-ORDER-Y" }));
    } else {
      await expect(scoped.vouchers.get("V-STORE-Y")).rejects.toThrow();
      await expect(scoped.vouchers.get("V-ORDER-Y")).rejects.toThrow();
    }
  });

  it("returns 403 for out-of-scope product reads and price writes at the dependency layer", async () => {
    const deps = scopeDeps(seeded(), access());
    expect((await handleApi(request("/api/products/P-Y"), deps)).status).toBe(403);
    expect((await handleApi(request("/api/products/P-Y/price", { method: "PATCH", body: JSON.stringify({ price: 200 }), headers: { "content-type": "application/json" } }), deps)).status).toBe(403);
  });

  it("case 16: denies price writes and imports without the required permission", async () => {
    const deps = scopeDeps(seeded(), access([]));
    const threshold = await handleApi(request("/api/products/P-X/price", { method: "PATCH", body: JSON.stringify({ price: 200 }), headers: { "content-type": "application/json" } }), deps);
    const importResponse = await handleApi(request("/api/imports", { method: "POST", body: JSON.stringify({ kind: "sales", csv: "jan,store,date,quantity\nP-X,S-X,2026-12-20,1", mapping: { jan: "jan", store: "store", date: "date", quantity: "quantity" } }), headers: { "content-type": "application/json" } }), deps);
    expect(threshold.status).toBe(403);
    expect(importResponse.status).toBe(403);
  });

  it("case 17: denies a permitted write when its target is outside scope", async () => {
    const deps = scopeDeps(seeded(), access());
    const response = await handleApi(request("/api/products/P-Y/price", { method: "PATCH", body: JSON.stringify({ price: 200 }), headers: { "content-type": "application/json" } }), deps);
    expect(response.status).toBe(403);
  });

  it("case 18b: denies a price write on a department node outside scope even when a sibling department is visible", async () => {
    const base = seeded();
    base.storesData[0].departments.push("books");
    base.productsData.push(product("P-B", "books"));
    const siblingPlacement = { storeNodeIds: placement.storeNodeIds, departmentNodeIds: new Map([["S-X", new Map([["stationery", "X1"], ["books", "X2"]])]]) };
    const deps = scopeDeps(base, { ...access(["data-import", "organization-management", "price-change"]), visibleNodeIds: new Set(["X1"]), placement: siblingPlacement });
    const denied = await handleApi(request("/api/products/P-B/price", { method: "PATCH", body: JSON.stringify({ price: 200 }), headers: { "content-type": "application/json" } }), deps);
    const allowed = await handleApi(request("/api/products/P-X/price", { method: "PATCH", body: JSON.stringify({ price: 200 }), headers: { "content-type": "application/json" } }), deps);
    expect(denied.status).toBe(403);
    expect(allowed.status).toBe(200);
  });

  it("does not list products or stock metrics for a store outside scope", async () => {
    const deps = scopeDeps(seeded(), access());
    const response = await handleApi(request("/api/products?storeId=S-Y"), deps);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([]);
  });

  it("denies the action log to users without a tenant-wide permission", async () => {
    const deps = scopeDeps(seeded(), access([ "data-import", "organization-management", "user-management"]));
    const response = await handleApi(request("/api/actions"), deps);
    expect(response.status).toBe(403);
  });

  it("rejects an out-of-scope import row per line instead of failing the whole import", async () => {
    const deps = scopeDeps(seeded(), access([ "data-import"]));
    const csv = "jan,store,date,quantity\nP-X,S-X,2026-12-20,1\nP-Y,S-Y,2026-12-20,1";
    const response = await handleApi(request("/api/imports", { method: "POST", body: JSON.stringify({ kind: "sales", csv, mapping: { jan: "jan", store: "store", date: "date", quantity: "quantity" } }), headers: { "content-type": "application/json" } }), deps);
    const body = await response.json() as { inserted: number; rejected: unknown[] };
    expect(response.status).toBe(200);
    expect(body.inserted).toBe(1);
    expect(body.rejected).toHaveLength(1);
  });

  it("case 18: allows a price write only on an affiliated node", async () => {
    const deps = scopeDeps(seeded(), access(["data-import", "organization-management", "price-change"]));
    const response = await handleApi(request("/api/products/P-X/price", { method: "PATCH", body: JSON.stringify({ price: 200 }), headers: { "content-type": "application/json" } }), deps);
    expect(response.status).toBe(200);
  });
});
