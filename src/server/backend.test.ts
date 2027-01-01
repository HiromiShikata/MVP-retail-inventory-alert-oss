import { describe, expect, it } from "vitest";
import { MemoryDeps } from "./adapter/memory";
import { handleApi } from "./adapter/http/router";
import type { Product, Stock } from "./domain/types";
import { returnPolicyView } from "./usecases/alerts";
import { recomputeAlerts } from "./usecases/alerts";

const product: Product = { id: "P-1", name: "商品", code: "C-1", jan: "4900000000000", department: "文具", condition: "new", price: 100, leadTimeDays: 5, safetyStock: 3, targetStock: 20 };
const stock: Stock = { storeId: "S-1", productId: "P-1", onHand: 2, inTransit: 1, onOrder: 2, asOf: "2026-12-01" };
const req = (path: string, init?: RequestInit) => new Request(`https://test.local${path}`, init);

describe("backend use cases", () => {
  it("emits return-deadline only for consignment stock within thirty days", async () => {
    const cases = [
      { tradeTerm: "新刊委託" as const, days: 10, expected: true },
      { tradeTerm: "買切" as const, days: 10, expected: false },
      { tradeTerm: "新刊委託" as const, days: 40, expected: false },
    ];
    for (const testCase of cases) {
      const deps = new MemoryDeps();
      const returnDeadline = new Date(Date.UTC(2026, 11, 18 + testCase.days)).toISOString().slice(0, 10);
      deps.productsData.push({ ...product, tradeTerm: testCase.tradeTerm, returnDeadline });
      deps.stocks.push({ ...stock, onHand: 100, inTransit: 0, onOrder: 0 });
      await recomputeAlerts(deps, new Date("2026-12-18T00:00:00Z"), true);
      expect(deps.alertsData.some(alert => alert.kind === "return-deadline")).toBe(testCase.expected);
    }
  });

  it("computes reorder and required quantity and creates one alert row per kind", async () => {
    const deps = new MemoryDeps();
    deps.productsData.push(product); deps.stocks.push(stock);
    for (let i = 0; i < 365; i += 1) deps.salesData.push({ storeId: "S-1", productId: "P-1", soldOn: `2026-${String((i % 12) + 1).padStart(2, "0")}-01`, quantity: 1 });
    const response = await handleApi(req("/api/imports", { method: "POST", body: JSON.stringify({ kind: "sales", csv: "jan,store,date,quantity\n4900000000000,S-1,2026-12-01,1", mapping: { jan: "jan", store: "store", date: "date", quantity: "quantity" } }), headers: { "content-type": "application/json" } }), deps);
    expect(response.status).toBe(200);
    expect(new Set((await deps.alerts.list()).map(alert => `${alert.productId}:${alert.storeId}`)).size).toBe(1);
  });

  it("persists a null amount for generic sales imports", async () => {
    const deps = new MemoryDeps();
    deps.productsData.push(product);
    const response = await handleApi(req("/api/imports", { method: "POST", body: JSON.stringify({ kind: "sales", csv: "jan,store,date,quantity\n4900000000000,S-1,2026-12-01,1", mapping: { jan: "jan", store: "store", date: "date", quantity: "quantity" } }), headers: { "content-type": "application/json" } }), deps);

    expect(response.status).toBe(200);
    expect(deps.salesData).toEqual([{ storeId: "S-1", productId: "P-1", soldOn: "2026-12-01", quantity: 1, amount: null }]);
  });

  it("maps return policy details from the alert read model", () => {
    expect(returnPolicyView({ id: "P-1", name: "商品", code: "C", jan: "J", department: "本・コミック", condition: "new", price: 100, leadTimeDays: 1, safetyStock: 1, targetStock: 1, tradeTerm: "新刊委託", returnDeadline: "2026-12-20" }, "2026-12-18")).toEqual({ returnable: true, returnDeadline: "2026-12-20", returnReason: "返品期限 2026-12-20" });
    expect(returnPolicyView(undefined, "2026-12-18")).toEqual({ returnable: false, returnDeadline: null, returnReason: "返品期限 －" });
  });

  it("returns persisted order and voucher lines", async () => {
    const deps = new MemoryDeps();
    deps.productsData.push(product); deps.stocks.push({ ...stock, onHand: 0, inTransit: 0, onOrder: 0 });
    deps.alertsData.push({ id: "A-1", kind: "reorder-point-breach", productId: "P-1", storeId: "S-1", status: "未対応", createdAt: "2026-12-01" });
    const orderResponse = await handleApi(req("/api/alerts/A-1/order", { method: "POST" }), deps);
    const order = await orderResponse.json() as { id: string; lines: unknown[] };
    expect(order.lines).toHaveLength(1);
    const readOrder = await (await handleApi(req(`/api/orders/${order.id}`), deps)).json() as { lines: unknown[] };
    expect(readOrder.lines).toHaveLength(1);
    const voucher = await (await handleApi(req("/api/vouchers", { method: "POST", body: JSON.stringify({ supplier: "仕入先", type: "請求書", date: "2026-12-01", total: 200, storeId: "S-001", lines: [{ name: "商品", quantity: 2, unitPrice: 100 }] }), headers: { "content-type": "application/json" } }), deps)).json() as { id: string };
    const readVoucher = await (await handleApi(req(`/api/vouchers/${voucher.id}`), deps)).json() as { lines: unknown[]; total: number };
    expect(readVoucher.lines).toHaveLength(1); expect(readVoucher.total).toBe(200);
  });

  it("lists an alert-created order with the seed order number and date formats", async () => {
    const deps = new MemoryDeps();
    deps.productsData.push(product);
    deps.stocks.push({ ...stock, onHand: 0, inTransit: 0, onOrder: 0 });
    deps.alertsData.push({ id: "A-1", kind: "reorder-point-breach", productId: "P-1", storeId: "S-1", status: "未対応", createdAt: "2026-12-01" });

    const createdResponse = await handleApi(req("/api/alerts/A-1/order", { method: "POST" }), deps);
    expect(createdResponse.status).toBe(200);
    const created = await createdResponse.json() as { id: string; createdAt: string };
    const listed = await (await handleApi(req("/api/orders"), deps)).json() as { id: string; createdAt: string }[];

    expect(listed).toContainEqual(expect.objectContaining({ id: created.id, createdAt: created.createdAt }));
    expect(created.id).toMatch(/^O-\d{3}$/);
    expect(created.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("persists a voucher store and rejects a missing store", async () => {
    const deps = new MemoryDeps();
    const input = { supplier: "仕入先", type: "請求書", date: "2026-12-01", total: 200, storeId: "S-001", lines: [{ name: "商品", quantity: 2, unitPrice: 100 }] };
    const created = await handleApi(req("/api/vouchers", { method: "POST", body: JSON.stringify(input), headers: { "content-type": "application/json" } }), deps);
    expect(created.status).toBe(201);
    const voucher = await created.json() as { id: string; storeId: string };
    expect(voucher.storeId).toBe("S-001");
    const read = await handleApi(req(`/api/vouchers/${voucher.id}`), deps);
    expect((await read.json() as { storeId: string }).storeId).toBe("S-001");
    const missing = await handleApi(req("/api/vouchers", { method: "POST", body: JSON.stringify({ ...input, storeId: undefined }), headers: { "content-type": "application/json" } }), deps);
    expect(missing.status).toBe(400);
    expect(await missing.json()).toEqual({ error: "店舗を指定してください" });
  });

  it("rejects malformed CSV with line number and reason, and invalid transitions with 409", async () => {
    const deps = new MemoryDeps(); deps.productsData.push(product);
    const response = await handleApi(req("/api/imports", { method: "POST", body: JSON.stringify({ kind: "sales", csv: "jan,store,date,quantity\n4900000000000,S-1,2026-12-01,nope", mapping: { jan: "jan", store: "store", date: "date", quantity: "quantity" } }), headers: { "content-type": "application/json" } }), deps);
    expect(await response.json()).toEqual({ inserted: 0, rejected: [{ line: 2, reason: expect.any(String) }], duplicates: 0 });
    deps.ordersData.push({ id: "O-1", storeId: "S-1", status: "入荷済み", supplier: "x", createdAt: "2026-12-01", lines: [] });
    expect((await handleApi(req("/api/orders/O-1/transition", { method: "POST", body: JSON.stringify({ to: "提案" }), headers: { "content-type": "application/json" } }), deps)).status).toBe(409);
  });
});

describe("idempotent order transitions", () => {
  it("returns the unchanged order for the current state", async () => {
    const deps = new MemoryDeps();
    const order = { id: "O-1", storeId: "S-1", status: "発注済み" as const, supplier: "x", createdAt: "2026-12-01", lines: [] };
    deps.ordersData.push(order);
    const response = await handleApi(req("/api/orders/O-1/transition", { method: "POST", body: JSON.stringify({ to: "発注済み" }), headers: { "content-type": "application/json" } }), deps);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(order);
  });
  it("limits the alert summary rates to one store when storeId is given", async () => {
    const deps = new MemoryDeps();
    deps.productsData.push(product);
    deps.stocks.push({ ...stock, storeId: "S-1", onHand: 10 }, { ...stock, storeId: "S-2", onHand: 90 });
    deps.salesData.push({ storeId: "S-1", productId: "P-1", soldOn: "2026-12-01", quantity: 10 });
    const summaryOf = async (query: string) => (await handleApi(req(`/api/alerts/summary${query}`), deps)).json() as Promise<{ sellThroughRate: number | null }>;
    expect((await summaryOf("?storeId=S-1")).sellThroughRate).toBe(0.5);
    expect((await summaryOf("?storeId=S-2")).sellThroughRate).toBe(0);
    expect((await summaryOf("")).sellThroughRate).toBeCloseTo(10 / 110, 10);
  });
  it("counts the products without a purchase cost in the alert summary", async () => {
    const deps = new MemoryDeps();
    deps.productsData.push(product, { ...product, id: "P-2", jan: "JAN-2" });
    deps.purchaseCostsData.push({ productId: "P-1", unitCost: 300, arrivedOn: "2026-12-01" });
    const response = await handleApi(req("/api/alerts/summary"), deps);
    expect(await response.json()).toMatchObject({ productsWithoutCostCount: 1 });
  });
});
