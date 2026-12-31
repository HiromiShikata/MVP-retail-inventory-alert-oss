import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const { stores } = vi.hoisted(() => ({ stores: [{ id: "S-1", name: "全店対象店", departments: [] }, { id: "S-2", name: "別店舗", departments: [] }] }));
vi.mock("../api/client", () => ({ api: { stores: vi.fn().mockResolvedValue(stores), alerts: vi.fn().mockResolvedValue([]), products: vi.fn().mockResolvedValue([]), alertSummary: vi.fn().mockResolvedValue({ sellThroughRate: null, crossRatio: null, productsWithoutCostCount: 0 }), orders: vi.fn().mockResolvedValue([]), vouchers: vi.fn().mockResolvedValue([]) } }));
vi.mock("../alerts/adapter/repository/useAlerts", () => ({ useAlerts: () => ({ rows: [{ id: "A-1", kind: "stagnation", productId: "P-1", storeId: "S-2", status: "未対応" }], products: [{ id: "P-1", name: "別店舗の商品", jan: "J", code: "C", department: "book", condition: "new", price: 1 }], stores, summary: { sellThroughRate: null, crossRatio: null, productsWithoutCostCount: 0 }, setRows: vi.fn(), setProducts: vi.fn() }) }));
vi.mock("../products/adapter/repository/useProducts", () => ({ useProducts: () => ({ rows: [], setRows: vi.fn() }) }));
vi.mock("../stores/adapter/repository/useStores", () => ({ useStores: () => ({ rows: [], setRows: vi.fn() }) }));
vi.mock("../orders/adapter/repository/useOrders", () => ({ useOrders: () => ({ rows: [], products: [], setRows: vi.fn() }) }));
vi.mock("../vouchers/adapter/repository/useVouchers", () => ({ useVouchers: () => ({ rows: [], orders: [], stores: [], setRows: vi.fn() }) }));
import { App } from "../App";

afterEach(() => { location.hash = "#/alerts"; });
describe("store scope", () => {
  it("offers 全店 first and filters the current screen after selecting a store", async () => {
    location.hash = "#/alerts";
    render(<App />);
    const storeSelect = await screen.findByRole("combobox", { name: "店舗" });
    expect(storeSelect.querySelector("option")?.textContent).toBe("全店");
    fireEvent.change(storeSelect, { target: { value: "S-1" } });
    await waitFor(() => expect(screen.queryByText("別店舗の商品")).toBeNull());
  });
});
