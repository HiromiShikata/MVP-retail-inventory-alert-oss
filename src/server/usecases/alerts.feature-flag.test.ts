import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date("2026-12-24T12:00:00Z")); });
afterEach(() => vi.useRealTimers());
import { MemoryDeps } from "../adapter/memory";
import { listAlerts } from "./alerts";

describe("origin alert calculations when demand forecast is disabled", () => {
  it("keeps the origin/main denominator when the only sale is a month-first total", async () => {
    const deps = new MemoryDeps();
    deps.storesData.push({ id: "S-ORIGIN", name: "Origin store", departments: ["book"] });
    deps.productsData.push({ id: "P-ORIGIN", name: "Origin product", code: "C-ORIGIN", jan: "J-ORIGIN", department: "book", condition: "new", price: 100, leadTimeDays: 7, safetyStock: 2, targetStock: 10, netTrendTerm: null });
    deps.stocks.push({ storeId: "S-ORIGIN", productId: "P-ORIGIN", onHand: 1, inTransit: 0, onOrder: 0, asOf: "2026-12-03" });
    deps.salesData.push({ storeId: "S-ORIGIN", productId: "P-ORIGIN", soldOn: "2026-12-01", quantity: 10 });
    deps.stockDailyData.push(
      { storeId: "S-ORIGIN", productId: "P-ORIGIN", date: "2026-12-02", onHand: 0 },
      { storeId: "S-ORIGIN", productId: "P-ORIGIN", date: "2026-12-03", onHand: 0 },
    );
    deps.alertsData.push({ id: "A-ORIGIN", kind: "reorder-point-breach", productId: "P-ORIGIN", storeId: "S-ORIGIN", status: "未対応", createdAt: "2026-12-03T00:00:00Z" });

    const [alert] = await listAlerts(deps, undefined, undefined, false);
    expect(alert.stockDays).toBeCloseTo(2.4, 9);
    expect(alert.targetStock).toBeCloseTo(8.75, 9);
    expect(alert.quantity).toBe(8);
    expect(alert.reorderBreakdown?.dailyDemand).toBeCloseTo(0.41666666666666674, 9);
    expect(alert.reorderBreakdown?.reorderPoint).toBeCloseTo(5.833333333333334, 9);
  });
});

import { getProductDemandForecast } from "./getProductDemandForecast";
import type { Product, Sale } from "../domain/types";

const parityProduct: Product = { id: "P-PARITY", name: "Parity product", code: "C-PARITY", jan: "J-PARITY", department: "book", condition: "new", price: 100, leadTimeDays: 7, safetyStock: 2, targetStock: 10, netTrendTerm: "parity trend" };
const parityTrendRows = Array.from({ length: 52 }, (_, index) => { const date = new Date(Date.UTC(2025, 11, 29 + index * 7)); return { weekStart: date.toISOString().slice(0, 10), value: index < 48 ? 40 : 80, searchTerm: "parity trend", fetchedAt: "2026-12-24T00:00:00.000Z" }; });
const paritySales: Sale[] = [
  { storeId: "S-PARITY", productId: "P-PARITY", soldOn: "2025-01-01", quantity: 1000, amount: 100000 },
  { storeId: "S-PARITY", productId: "P-PARITY", soldOn: "2026-12-15", quantity: 10, amount: 500 },
  { storeId: "S-PARITY", productId: "P-PARITY", soldOn: "2026-12-22", quantity: 5 },
];

describe("demand forecast flag calculation parity", () => {
  it("pins OFF to origin/main and ON to current-head values for old, priced, unpriced and trend rows", async () => {
    const deps = new MemoryDeps(null, { googleTrends: parityTrendRows });
    deps.productsData.push(parityProduct);
    deps.salesData.push(...paritySales);
    deps.stocks.push({ storeId: "S-PARITY", productId: "P-PARITY", onHand: 1, inTransit: 0, onOrder: 0, asOf: "2026-12-24" });
    deps.alertsData.push({ id: "A-PARITY", kind: "reorder-point-breach", productId: "P-PARITY", storeId: "S-PARITY", status: "未対応", createdAt: "2026-12-24T00:00:00Z" });

    const [alert] = await listAlerts(deps, undefined, undefined, false);
    expect(alert.stockDays).toBeCloseTo(0.5316620650522919, 9);
    expect(alert.targetStock).toBeCloseTo(90.99773414889434, 9);
    expect(alert.quantity).toBe(90);
    expect(alert.reorderBreakdown?.dailyDemand).toBeCloseTo(1.8808940222237682, 9);
    expect(alert.reorderBreakdown?.safetyStock).toBeCloseTo(51.4989596821952, 9);
    expect(alert.reorderBreakdown?.reorderPoint).toBeCloseTo(77.83147599332796, 9);
    await getProductDemandForecast(deps, "P-PARITY", "2026-12-24");
  });
});
