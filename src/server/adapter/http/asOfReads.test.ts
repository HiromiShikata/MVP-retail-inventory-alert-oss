/** @vitest-environment node */
import { describe, expect, it } from "vitest";
import { MemoryDeps } from "../memory";
import { handleApi } from "./router";
import type { Order, Voucher } from "../../domain/types";

const request = (path: string, init?: RequestInit) => new Request(`https://test.local${path}`, init);
const asOf = "2026-12-20";
const product = {
  id: "P-1",
  name: "Product",
  code: "C-1",
  jan: "J-1",
  department: "books",
  condition: "new",
  price: 100,
  leadTimeDays: 7,
  safetyStock: 0,
  targetStock: 0,
} as const;

const seededReads = () => {
  const deps = new MemoryDeps();
  deps.storesData.push({ id: "S-1", name: "Store", departments: ["books"] });
  deps.productsData.push(product);
  deps.stockMovementsData.push(
    { storeId: "S-1", productId: "P-1", occurredOn: "2026-12-19", kind: "opening", onHandDelta: 10, inTransitDelta: 2, onOrderDelta: 3 },
    { storeId: "S-1", productId: "P-1", occurredOn: "2026-12-21", kind: "adjustment", onHandDelta: 90, inTransitDelta: 80, onOrderDelta: 70 },
  );
  deps.stocks.push({ storeId: "S-1", productId: "P-1", onHand: 100, inTransit: 82, onOrder: 73, asOf: "2026-12-21" });
  deps.salesData.push(
    { storeId: "S-1", productId: "P-1", soldOn: "2026-12-19", quantity: 4 },
    { storeId: "S-1", productId: "P-1", soldOn: "2026-12-21", quantity: 60 },
  );
  deps.purchaseCostsData.push(
    { productId: "P-1", unitCost: 10, arrivedOn: "2026-12-19" },
    { productId: "P-1", unitCost: 20, arrivedOn: "2026-12-21" },
  );
  deps.purchaseCostRebuilt = true;
  return deps;
};

const seededAlertBreakdown = () => {
  const deps = new MemoryDeps();
  deps.storesData.push({ id: "S-1", name: "Store", departments: ["books"] });
  deps.productsData.push({ ...product, leadTimeDays: 7, targetStock: 40 });
  deps.stockMovementsData.push(
    { storeId: "S-1", productId: "P-1", occurredOn: "2026-12-01", kind: "opening", onHandDelta: 1, inTransitDelta: 0, onOrderDelta: 0 },
    { storeId: "S-1", productId: "P-1", occurredOn: "2026-12-26", kind: "adjustment", onHandDelta: 99, inTransitDelta: 0, onOrderDelta: 0 },
  );
  deps.stocks.push({ storeId: "S-1", productId: "P-1", onHand: 100, inTransit: 0, onOrder: 0, asOf: "2026-12-26" });
  deps.salesData.push(
    { storeId: "S-1", productId: "P-1", soldOn: "2026-01-01", quantity: 31 },
    { storeId: "S-1", productId: "P-1", soldOn: "2026-06-01", quantity: 600 },
    { storeId: "S-1", productId: "P-1", soldOn: "2026-12-01", quantity: 31 },
  );
  deps.alertsData.push(
    { id: "A-OLD", kind: "reorder-point-breach", productId: "P-1", storeId: "S-1", status: "未対応", createdAt: "2026-01-10T00:00:00Z" },
    { id: "A-NEW", kind: "shortage-risk", productId: "P-1", storeId: "S-1", status: "未対応", createdAt: "2026-06-10T00:00:00Z" },
  );
  return deps;
};

describe("as-of HTTP reads", () => {
  it("uses the selected date for every alert breakdown and dashboard alert row", async () => {
    const deps = seededAlertBreakdown();
    const alerts = await (await handleApi(request("/api/alerts?asOf=2026-12-20"), deps)).json() as Array<{ productId: string; reorderBreakdown?: Record<string, number> }>;
    const dashboard = await (await handleApi(request("/api/dashboard?asOf=2026-12-20"), deps)).json() as { toPurchase: Array<{ productId: string; reorderBreakdown?: Record<string, number> }> };
    const values = (row: { reorderBreakdown?: Record<string, number> }) => Object.fromEntries(["dailyDemand", "safetyStock", "reorderPoint", "targetStock", "orderQuantity"].map((key) => [key, row.reorderBreakdown?.[key]]));

    expect(alerts).toHaveLength(2);
    expect(values(alerts[0]!)).toEqual(values(alerts[1]!));
    expect(dashboard.toPurchase).toHaveLength(1);
    expect(values(dashboard.toPurchase[0]!)).toEqual(values(alerts[0]!));
  });

  it("creates the quantity shown by the alert screen for both dated and latest ordering", async () => {
    const datedDeps = seededAlertBreakdown();
    const datedAlerts = await (await handleApi(request("/api/alerts?asOf=2026-12-20"), datedDeps)).json() as Array<{ id: string; reorderBreakdown?: { orderQuantity: number } }>;
    const datedOrderResponse = await handleApi(request(`/api/alerts/${datedAlerts[0]!.id}/order?asOf=2026-12-20`, { method: "POST" }), datedDeps, () => new Date("2026-12-26T00:00:00Z"));
    expect(datedOrderResponse.status).toBe(200);
    const datedOrder = await datedOrderResponse.json() as { lines: Array<{ quantity: number }> };
    expect(datedOrder).toMatchObject({ lines: expect.any(Array) });
    expect(datedOrder.lines[0]?.quantity).toBe(datedAlerts[0]?.reorderBreakdown?.orderQuantity);

    const latestDeps = seededAlertBreakdown();
    const latestAlerts = await (await handleApi(request("/api/alerts"), latestDeps, () => new Date("2026-12-26T00:00:00Z"))).json() as Array<{ id: string; reorderBreakdown?: { orderQuantity: number } }>;
    const latestOrderResponse = await handleApi(request(`/api/alerts/${latestAlerts[0]!.id}/order`, { method: "POST" }), latestDeps, () => new Date("2026-12-26T00:00:00Z"));
    expect(latestOrderResponse.status).toBe(200);
    const latestOrder = await latestOrderResponse.json() as { lines: Array<{ quantity: number }> };
    expect(latestOrder.lines[0]?.quantity).toBe(latestAlerts[0]?.reorderBreakdown?.orderQuantity);
  });

  it("uses the ordered alert pair when dated stock contains another pair first", async () => {
    const deps = seededAlertBreakdown();
    deps.productsData.unshift({ ...product, id: "P-0", code: "C-0", jan: "J-0", targetStock: 1 });
    deps.stockMovementsData.unshift({ storeId: "S-0", productId: "P-0", occurredOn: "2026-12-01", kind: "opening", onHandDelta: 1000, inTransitDelta: 0, onOrderDelta: 0 });
    deps.stocks.unshift({ storeId: "S-0", productId: "P-0", onHand: 1000, inTransit: 0, onOrder: 0, asOf: "2026-12-01" });

    const datedAlerts = await (await handleApi(request("/api/alerts?asOf=2026-12-20"), deps)).json() as Array<{ id: string; reorderBreakdown?: { onHand: number; orderQuantity: number } }>;
    const alert = datedAlerts.find((row) => row.id === "A-OLD");
    expect(alert?.reorderBreakdown?.onHand).toBe(1);
    const orderResponse = await handleApi(request("/api/alerts/A-OLD/order?asOf=2026-12-20", { method: "POST" }), deps, () => new Date("2026-12-26T00:00:00Z"));
    expect(orderResponse.status).toBe(200);
    const order = await orderResponse.json() as { lines: Array<{ quantity: number }> };
    expect(order.lines[0]?.quantity).toBe(alert?.reorderBreakdown?.orderQuantity);
  });

  it("includes a timestamped order placed on asOf when resolving supplier lead time and order quantity", async () => {
    const timestamped = seededAlertBreakdown();
    const dateOnly = seededAlertBreakdown();
    const prepareSupplierHistory = (deps: MemoryDeps, orderedAt: string) => {
      deps.productsData.push({ ...product, id: "P-2", code: "C-2", jan: "J-2", department: "music" });
      deps.historyData.push(
        { productId: "P-1", supplier: "Supplier-X", orderedAt, receivedOn: null },
        { productId: "P-2", supplier: "Supplier-X", orderedAt: "2026-12-10", receivedOn: "2026-12-20" },
      );
    };
    prepareSupplierHistory(timestamped, "2026-12-20T01:23:45.678Z");
    prepareSupplierHistory(dateOnly, "2026-12-20");
    const breakdown = (row: { reorderBreakdown?: Record<string, number> }) => Object.fromEntries(["dailyDemand", "leadTimeDays", "safetyStock", "reorderPoint", "targetStock", "orderQuantity"].map((key) => [key, row.reorderBreakdown?.[key]]));
    const read = async (deps: MemoryDeps) => (await handleApi(request("/api/alerts?asOf=2026-12-20"), deps)).json() as Promise<Array<{ id: string; reorderBreakdown?: Record<string, number> }>>;
    const timestampedAlert = (await read(timestamped)).find((row) => row.id === "A-OLD")!;
    const dateOnlyAlert = (await read(dateOnly)).find((row) => row.id === "A-OLD")!;

    expect(dateOnlyAlert.reorderBreakdown?.leadTimeDays).toBe(10);
    expect(timestampedAlert.reorderBreakdown?.leadTimeDays).toBe(10);
    expect(breakdown(timestampedAlert)).toEqual(breakdown(dateOnlyAlert));
    const timestampedOrderResponse = await handleApi(request("/api/alerts/A-OLD/order?asOf=2026-12-20", { method: "POST" }), timestamped, () => new Date("2026-12-26T00:00:00Z"));
    const dateOnlyOrderResponse = await handleApi(request("/api/alerts/A-OLD/order?asOf=2026-12-20", { method: "POST" }), dateOnly, () => new Date("2026-12-26T00:00:00Z"));
    const timestampedOrder = await timestampedOrderResponse.json() as { lines: Array<{ quantity: number }> };
    const dateOnlyOrder = await dateOnlyOrderResponse.json() as { lines: Array<{ quantity: number }> };
    expect(timestampedOrder.lines[0]?.quantity).toBe(timestampedAlert.reorderBreakdown?.orderQuantity);
    expect(timestampedOrder.lines[0]?.quantity).toBe(dateOnlyOrder.lines[0]?.quantity);
  });

  it("ignores a timestamped order placed after asOf when resolving supplier lead time and order quantity", async () => {
    const baseline = seededAlertBreakdown();
    const afterAsOf = seededAlertBreakdown();
    const prepareSupplierHistory = (deps: MemoryDeps, orderedAt?: string) => {
      deps.productsData.push({ ...product, id: "P-2", code: "C-2", jan: "J-2", department: "music" });
      deps.historyData.push({ productId: "P-2", supplier: "Supplier-X", orderedAt: "2026-12-10", receivedOn: "2026-12-20" });
      if (orderedAt) deps.historyData.push({ productId: "P-1", supplier: "Supplier-X", orderedAt, receivedOn: null });
    };
    prepareSupplierHistory(baseline);
    prepareSupplierHistory(afterAsOf, "2026-12-21T01:23:45.678Z");
    const readAlert = async (deps: MemoryDeps) => ((await (await handleApi(request("/api/alerts?asOf=2026-12-20"), deps)).json()) as Array<{ id: string; reorderBreakdown?: Record<string, number> }>).find((row) => row.id === "A-OLD")!;
    const baselineAlert = await readAlert(baseline);
    const afterAsOfAlert = await readAlert(afterAsOf);
    expect(baselineAlert.reorderBreakdown?.leadTimeDays).toBe(7);
    expect(afterAsOfAlert.reorderBreakdown?.leadTimeDays).toBe(7);
    expect(afterAsOfAlert.reorderBreakdown?.orderQuantity).toBe(baselineAlert.reorderBreakdown?.orderQuantity);
    const baselineOrderResponse = await handleApi(request("/api/alerts/A-OLD/order?asOf=2026-12-20", { method: "POST" }), baseline, () => new Date("2026-12-26T00:00:00Z"));
    const afterAsOfOrderResponse = await handleApi(request("/api/alerts/A-OLD/order?asOf=2026-12-20", { method: "POST" }), afterAsOf, () => new Date("2026-12-26T00:00:00Z"));
    const baselineOrder = await baselineOrderResponse.json() as { lines: Array<{ quantity: number }> };
    const afterAsOfOrder = await afterAsOfOrderResponse.json() as { lines: Array<{ quantity: number }> };
    expect(afterAsOfOrder.lines[0]?.quantity).toBe(baselineOrder.lines[0]?.quantity);
  });

  it("ignores receipts after asOf for the alert breakdown and dated order quantity", async () => {
    const withoutFutureReceipt = seededAlertBreakdown();
    const withFutureReceipt = seededAlertBreakdown();
    withFutureReceipt.historyData.push({ productId: "P-1", supplier: "Supplier", orderedAt: "2026-12-19", receivedOn: "2026-12-25" });
    const breakdown = (row: { reorderBreakdown?: Record<string, number> }) => Object.fromEntries(["dailyDemand", "leadTimeDays", "safetyStock", "reorderPoint", "targetStock", "orderQuantity"].map((key) => [key, row.reorderBreakdown?.[key]]));
    const read = async (deps: MemoryDeps) => (await handleApi(request("/api/alerts?asOf=2026-12-20"), deps)).json() as Promise<Array<{ id: string; reorderBreakdown?: Record<string, number> }>>;
    const baselineAlert = (await read(withoutFutureReceipt)).find((row) => row.id === "A-OLD")!;
    const futureReceiptAlert = (await read(withFutureReceipt)).find((row) => row.id === "A-OLD")!;

    expect(breakdown(futureReceiptAlert)).toEqual(breakdown(baselineAlert));
    const baselineOrderResponse = await handleApi(request("/api/alerts/A-OLD/order?asOf=2026-12-20", { method: "POST" }), withoutFutureReceipt, () => new Date("2026-12-26T00:00:00Z"));
    const futureReceiptOrderResponse = await handleApi(request("/api/alerts/A-OLD/order?asOf=2026-12-20", { method: "POST" }), withFutureReceipt, () => new Date("2026-12-26T00:00:00Z"));
    const baselineOrder = await baselineOrderResponse.json() as { lines: Array<{ quantity: number }> };
    const futureReceiptOrder = await futureReceiptOrderResponse.json() as { lines: Array<{ quantity: number }> };
    expect(baselineOrder.lines[0]?.quantity).toBe(baselineAlert.reorderBreakdown?.orderQuantity);
    expect(futureReceiptOrder.lines[0]?.quantity).toBe(futureReceiptAlert.reorderBreakdown?.orderQuantity);
    expect(futureReceiptOrder.lines[0]?.quantity).toBe(baselineOrder.lines[0]?.quantity);
  });

  it("rebuilds dashboard stock and values from movements and costs through the selected day", async () => {
    const body = await (await handleApi(request(`/api/dashboard?asOf=${asOf}`), seededReads())).json() as { summary: { stock: { productCount: number; amount: number | null } } };
    expect(body.summary.stock).toEqual({ productCount: 1, amount: 100 });
  });

  it("recomputes dashboard alerts using the selected day rather than today", async () => {
    const deps = seededReads();
    deps.productsData[0] = { ...product, tradeTerm: "新刊委託", returnDeadline: "2026-12-30" };
    deps.stocks[0] = { ...deps.stocks[0]!, onHand: 45, inTransit: 0, onOrder: 0 };
    deps.stockMovementsData = [{ ...deps.stockMovementsData[0]!, onHandDelta: 45, inTransitDelta: 0, onOrderDelta: 0 }];
    deps.salesData = [
      { storeId: "S-1", productId: "P-1", soldOn: "2026-12-19", quantity: 100 },
      { storeId: "S-1", productId: "P-1", soldOn: "2026-12-21", quantity: 100 },
    ];
    const body = await (await handleApi(request(`/api/dashboard?asOf=${asOf}`), deps)).json() as { stagnant: unknown[] };
    expect(body.stagnant).toEqual([]);
  });

  it("counts the products without a purchase cost arrived by the selected day in the alert summary", async () => {
    const deps = seededReads();
    deps.productsData.push({ ...product, id: "P-2", code: "C-2", jan: "J-2" });
    const body = await (await handleApi(request(`/api/alerts/summary?asOf=${asOf}`), deps)).json() as { productsWithoutCostCount: number };
    expect(body.productsWithoutCostCount).toBe(1);
  });

  it("returns inventory stock and sales-derived values through the selected day only", async () => {
    const rows = await (await handleApi(request(`/api/inventory?asOf=${asOf}`), seededReads())).json() as Array<{ onHand: number; inTransit?: number; onOrder: number; stockValueAmount: number | null }>;
    expect(rows).toEqual([expect.objectContaining({ onHand: 10, onOrder: 3, stockValueAmount: 100 })]);
  });

  it("returns orders created by the selected day with status reconstructed from logs", async () => {
    const deps = seededReads();
    const order = (id: string, createdAt: string, status: Order["status"]): Order => ({ id, storeId: "S-1", status, supplier: "Supplier", createdAt, lines: [] });
    deps.ordersData.push(
      order("O-1", "2026-12-19T00:00:00Z", "発注済み"),
      order("O-after", "2026-12-21T00:00:00Z", "提案"),
      order("O-none", "2026-12-19T00:00:00Z", "入荷済み"),
      order("O-fallback", "2026-12-19T00:00:00Z", "入荷済み"),
    );
    deps.logs.push(
      { kind: "order", target: "O-1", at: "2026-12-18T00:00:00Z", before: order("O-1", "2026-12-19T00:00:00Z", "提案"), after: order("O-1", "2026-12-19T00:00:00Z", "承認待ち") },
      { kind: "order", target: "O-1", at: "2026-12-21T00:00:00Z", before: order("O-1", "2026-12-19T00:00:00Z", "承認待ち"), after: order("O-1", "2026-12-19T00:00:00Z", "発注済み") },
      { kind: "order", target: "O-fallback", at: "2026-12-21T00:00:00Z", before: order("O-fallback", "2026-12-19T00:00:00Z", "提案"), after: order("O-fallback", "2026-12-19T00:00:00Z", "承認待ち") },
    );
    const rows = await (await handleApi(request(`/api/orders?asOf=${asOf}`), deps)).json() as Order[];
    expect(rows.map(({ id, status }) => ({ id, status }))).toEqual([
      { id: "O-1", status: "承認待ち" },
      { id: "O-none", status: "入荷済み" },
      { id: "O-fallback", status: "提案" },
    ]);
  });

  it("returns vouchers dated by the selected day with statuses reconstructed from logs", async () => {
    const deps = seededReads();
    const voucher = (id: string, date: string, status: Voucher["status"]): Voucher => ({ id, supplier: "Supplier", type: "請求書", date, total: 100, status, storeId: "S-1", lines: [] });
    deps.vouchersData.push(voucher("V-1", "2026-12-19", "確定"), voucher("V-after", "2026-12-21", "読取済み"), voucher("V-none", "2026-12-19", "確認待ち"), voucher("V-fallback", "2026-12-19", "確定"));
    deps.logs.push(
      { kind: "voucher", target: "V-1", at: "2026-12-18T00:00:00Z", before: voucher("V-1", "2026-12-19", "読取済み"), after: voucher("V-1", "2026-12-19", "確認待ち") },
      { kind: "voucher", target: "V-1", at: "2026-12-21T00:00:00Z", before: voucher("V-1", "2026-12-19", "確認待ち"), after: voucher("V-1", "2026-12-19", "確定") },
      { kind: "voucher", target: "V-fallback", at: "2026-12-21T00:00:00Z", before: voucher("V-fallback", "2026-12-19", "読取済み"), after: voucher("V-fallback", "2026-12-19", "確認待ち") },
    );
    const rows = await (await handleApi(request(`/api/vouchers?asOf=${asOf}`), deps)).json() as Voucher[];
    expect(rows.map(({ id, status }) => ({ id, status }))).toEqual([
      { id: "V-1", status: "確認待ち" },
      { id: "V-none", status: "確認待ち" },
      { id: "V-fallback", status: "読取済み" },
    ]);
  });

  it("uses the selected day for store-product stock", async () => {
    const body = await (await handleApi(request(`/api/stores/S-1/products/P-1/stock?asOf=${asOf}`), seededReads())).json() as { asOf: string; stock: { onHand: number; inTransit: number; onOrder: number } };
    expect(body).toMatchObject({ asOf, stock: { onHand: 10, inTransit: 2, onOrder: 3 } });
  });

  it("uses only the selected day's preceding 365 days for store department stock days", async () => {
    const deps = seededReads();
    deps.storesData[0]!.departmentDetails = [{ key: "books", name: "books", newStockDays: null, usedStockDays: null }];
    deps.salesData = [
      { storeId: "S-1", productId: "P-1", soldOn: "2025-12-19", quantity: 10 },
      { storeId: "S-1", productId: "P-1", soldOn: asOf, quantity: 2 },
    ];
    const list = await (await handleApi(request(`/api/stores?asOf=${asOf}`), deps)).json() as { departmentDetails: { newStockDays: number | null }[] }[];
    const detail = await (await handleApi(request(`/api/stores/S-1?asOf=${asOf}`), deps)).json() as { departmentDetails: { newStockDays: number | null }[] };
    expect(list[0]?.departmentDetails[0]?.newStockDays).toBe(1825);
    expect(detail.departmentDetails[0]?.newStockDays).toBe(1825);
  });

  it.each(["2026-12-2", "2026-02-30", "yesterday"]) ("rejects invalid asOf %s on every time-point endpoint", async (invalid) => {
    const paths = ["dashboard", "inventory", "orders", "vouchers", "stores/S-1/products/P-1/stock"];
    for (const path of paths) expect((await handleApi(request(`/api/${path}?asOf=${invalid}`), seededReads())).status).toBe(400);
  });
});

describe("reads without asOf", () => {
  it("keeps the current empty responses for every endpoint", async () => {
    const deps = new MemoryDeps();
    const responses = await Promise.all(["dashboard", "inventory", "orders", "vouchers"].map(async (path) => (await handleApi(request(`/api/${path}`), deps)).json()));
    expect(responses).toEqual([
      { summary: { stock: { productCount: 0, amount: 0 }, toPurchase: { count: 0, amount: 0, withoutCostCount: 0 }, stagnant: { count: 0, amount: 0 }, shortageRisk: { count: 0, profitAmount: 0 }, productsWithoutCostCount: 0 }, toPurchase: [], stagnant: [] },
      [],
      [],
      [],
    ]);
    expect((await handleApi(request("/api/stores/S-1/products/P-1/stock"), deps)).status).toBe(404);
  });
});
