import { describe, expect, it } from "vitest";
import { buildStoreProductRoute, parseRoute } from "./route";

describe("store product route", () => {
  it("builds and parses a store-product hash", () => {
    const hash = buildStoreProductRoute("S-1", "P-1");
    expect(hash).toBe("#/stores/S-1/products/P-1");
    expect(parseRoute(hash)).toEqual({ screen: "store-product", storeId: "S-1", productId: "P-1" });
  });

  it.each([
    { hash: "#/alerts", expected: { screen: "alerts", id: null, tab: null, filters: {} } },
    { hash: "#/products/P-001?tab=stores&kind=shortage-risk", expected: { screen: "products", id: "P-001", tab: "stores", filters: { kind: "shortage-risk" } } },
    { hash: "#/orders/O-1?status=未対応", expected: { screen: "orders", id: "O-1", tab: null, filters: { status: "未対応" } } },
    { hash: "", expected: { screen: "dashboard", id: null, tab: null, filters: {} } },
  ])("keeps existing hash behavior for $hash", ({ hash, expected }) => {
    expect(parseRoute(hash)).toEqual(expected);
  });
});
