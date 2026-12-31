import { describe, expect, it } from "vitest";
import { alerts, products } from "../../domain/sampleData";
import { createOrderFromAlerts, LARGE_ORDER_AMOUNT_YEN } from "./orderActions";
import type { InventoryAlert, Product } from "../../domain/entities";

const product: Product = { id: "P-1", name: "商品", code: "C-1", jan: "J-1", department: "book", condition: "new", price: 2000, stock: 10, targetStock: 30, inTransit: 5, onOrder: 3, storeId: "S-1", tradeTerm: "委託" };
const alert = (kind: InventoryAlert["kind"]): InventoryAlert => ({ id: "A-1", kind, productId: "P-1", storeId: "S-1", status: "未対応" });

describe("createOrderFromAlerts", () => {
  it.each([["reorder-point-breach", "提案"], ["shortage-risk", "承認待ち"]] as const)("creates one line and status for %s", (kind, status) => {
    expect(createOrderFromAlerts([alert(kind)], [product], "O-4")).toMatchObject({ id: "O-4", storeId: "S-1", status, supplier: "仕入先未確定", lines: [{ productId: "P-1", quantity: 12, unitPrice: 2000 }] });
  });
  it.each([[LARGE_ORDER_AMOUNT_YEN, "提案"], [LARGE_ORDER_AMOUNT_YEN + 1, "承認待ち"]] as const)("applies the large order boundary", (price, status) => {
    expect(createOrderFromAlerts([alert("reorder-point-breach")], [{ ...product, targetStock: 11, inTransit: 0, onOrder: 0, price }], "O-5")?.status).toBe(status);
  });
  it("returns no order for a stagnation-only selection", () => {
    const stagnation = alerts.find((alert) => alert.kind === "stagnation");

    expect(stagnation).toBeDefined();
    expect(createOrderFromAlerts([stagnation!], products, "O-test")).toBeNull();
  });

  it("creates one order with only orderable alerts in a mixed selection", () => {
    const stagnation = alerts.find((alert) => alert.kind === "stagnation");
    const orderable = alerts.find((alert) => alert.kind === "shortage-risk" || alert.kind === "reorder-point-breach");

    expect(stagnation).toBeDefined();
    expect(orderable).toBeDefined();
    expect(createOrderFromAlerts([stagnation!, orderable!], products, "O-test")).toMatchObject({ id: "O-test", lines: [{ productId: orderable!.productId }] });
  });

  it("creates an alert order with the shortage rounded after floating-point noise", () => {
    const fractionalProduct = { ...product, targetStock: 16.000000000000004, stock: 0, inTransit: 0, onOrder: 0 };

    expect(createOrderFromAlerts([alert("reorder-point-breach")], [fractionalProduct], "O-6")).toMatchObject({
      id: "O-6",
      lines: [{ productId: "P-1", quantity: 16 }],
    });
  });
});
