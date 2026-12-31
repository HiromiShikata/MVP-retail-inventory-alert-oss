import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "./client";
import { setSelectedAsOf } from "./timePoint";

afterEach(() => {
  setSelectedAsOf(null);
  vi.restoreAllMocks();
});

describe("client time-point plumbing", () => {
  it.each([
    ["orders", () => api.orders()],
    ["vouchers", () => api.vouchers()],
    ["store-product stock", () => api.storeProductStock("S-1", "P-1")],
  ])("sends asOf for %s when a time point is selected", async (_name, call) => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("[]"));
    setSelectedAsOf("2026-12-20");
    await call();
    expect(fetchMock.mock.calls[0]?.[0]).toContain("asOf=2026-12-20");
  });

  it("sends no asOf when no time point is selected", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("[]"));
    await api.orders();
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/orders");
  });

  it("sends the selected asOf when creating an order from an alert", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ id: "O-1" })));
    setSelectedAsOf("2026-12-20");
    await api.createOrderFromAlert("A-1");
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/alerts/A-1/order?asOf=2026-12-20");
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({ method: "POST" });
  });

  it("encodes product ids in the net-trend path", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ state: "noValues", term: "商品" }), { status: 200 }),
    );
    await api.netTrend("T-SAMPLE-SHOP-sample department ");
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "/api/products/T-SAMPLE-SHOP-sample%20department%20/net-trend",
    );
  });
});
