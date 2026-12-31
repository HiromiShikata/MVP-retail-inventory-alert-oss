import { describe, expect, it } from "vitest";
import { alerts, orders, products, sampleAlertSnapshot, stores, vouchers } from "./sampleData";
import { deriveAlertKinds } from "./alert";
import { stockDays, averageDailySalesOverTwelveMonths } from "./inventory";
import type { Product } from "./entities";

describe("sample data", () => {
  it("provides the required stores, products, alerts, orders, and vouchers", () => {
    const storeNames = [
      "サンプル店舗A",
      "サンプル店舗B",
      "サンプル店舗C",
      "サンプル店舗D",
      "サンプル店舗E",
      "サンプル店舗F",
      "サンプル店舗G"
    ];
    const departments = ["trading-card", "game", "hobby", "book", "magazine", "cd", "stationery", "goods"] as const;
    const productIds = new Set(products.map((product) => product.id));
    const storeIds = new Set(stores.map((store) => store.id));

    expect(stores).toHaveLength(7);
    for (const storeName of storeNames) expect(stores.map((store) => store.name)).toContain(storeName);
    expect(products.length).toBeGreaterThanOrEqual(40);
    expect(new Set(products.map((product) => product.id)).size).toBe(products.length);
    expect(new Set(products.map((product) => product.name)).size).toBe(products.length);
    expect(new Set(products.map((product) => product.code)).size).toBe(products.length);
    for (const product of products as Product[]) {
      expect(product.stock).toBeGreaterThanOrEqual(0);
      expect(product.stock).toBeLessThanOrEqual(200);
      if (["book", "magazine", "cd", "stationery", "goods"].includes(product.department) && product.condition === "new") {
        expect(product.jan).toMatch(/^(978|491|4549)\d+$/);
        expect(product.jan).toMatch(/^\d{13}$/);
      }
      if (product.condition === "used") expect(product.jan).not.toMatch(/^\d{13}$/);
      if (product.department === "book") expect(product.price).toBeGreaterThanOrEqual(500);
      if (product.department === "book") expect(product.price).toBeLessThanOrEqual(3000);
      if (product.department === "trading-card") expect(product.price).toBeGreaterThanOrEqual(5000);
      if (product.department === "trading-card") expect(product.price).toBeLessThanOrEqual(20000);
      if (product.department === "game" && product.condition === "used") expect(product.price).toBeGreaterThanOrEqual(1000);
      if (product.department === "game" && product.condition === "used") expect(product.price).toBeLessThanOrEqual(8000);
    }
    for (const department of departments) expect(products.some((product) => product.department === department)).toBe(true);
    expect(alerts.length).toBeGreaterThanOrEqual(30);
    for (const kind of ["shortage-risk", "reorder-point-breach", "stagnation", "return-deadline", "price-drift"] as const) expect(alerts.some((alert) => alert.kind === kind)).toBe(true);
    for (const alert of alerts) {
      expect(productIds.has(alert.productId)).toBe(true);
      expect(storeIds.has(alert.storeId)).toBe(true);
      expect(["未対応", "対応中", "対応済み"]).toContain(alert.status);
    }
    expect(orders.length).toBeGreaterThanOrEqual(1);
    expect(vouchers.length).toBeGreaterThanOrEqual(1);
    expect(products.filter((product) => product.stock > 0).every((product) => (product.monthlySales ?? []).length === 12 && (product.monthlySales ?? []).every((sales) => sales > 0))).toBe(true);
    expect(orders.every((order) => (order.lines ?? []).every((line) => line.quantity > 0 && line.unitPrice > 0))).toBe(true);
  });

  it("derives every sample alert from its product snapshot", () => {
    for (const alert of alerts) {
      const product = products.find((item) => item.id === alert.productId);
      expect(product).toBeDefined();
      expect(deriveAlertKinds(sampleAlertSnapshot(product!))).toContain(alert.kind);
    }
    expect(new Set(alerts.map((alert) => alert.kind))).toEqual(new Set(["shortage-risk", "reorder-point-breach", "stagnation", "return-deadline", "price-drift"]));
  });

  it("assigns each product to a store carrying its department", () => {
    for (const product of products) {
      const store = stores.find((item) => item.id === product.storeId);
      expect(store?.departments).toContain(product.department);
    }
  });

  it("does not use variation in product names", () => {
    expect(products.every((product) => !product.name.includes("バリエーション"))).toBe(true);
  });

  it("uses department-specific JAN prefixes for new products", () => {
    for (const product of products) {
      if (product.condition === "used") continue;
      if (product.department === "book") expect(product.jan).toMatch(/^978/);
      else if (product.department === "magazine") expect(product.jan).toMatch(/^491/);
      else expect(product.jan).toMatch(/^(45|49)/);
    }
  });

  it("does not cap stock days", () => {
    const product = products.find((item) => {
      if (item.stock <= 0) return false;
      const days = stockDays(item.stock, averageDailySalesOverTwelveMonths(item.monthlySales));
      return days !== null && days > 180;
    });
    expect(product).toBeDefined();
    const days = stockDays(product!.stock, averageDailySalesOverTwelveMonths(product!.monthlySales));
    expect(days).toBeGreaterThan(180);
  });

  it("sets each voucher amount to the sum of its lines", () => {
    for (const voucher of vouchers) expect(voucher.lines.reduce((total, line) => total + line.quantity * line.unitPrice, 0)).toBe(voucher.amount);
  });
});
