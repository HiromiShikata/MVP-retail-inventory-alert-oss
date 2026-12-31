import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const { stores } = vi.hoisted(() => ({ stores: [{ id: "S-1", name: "全店対象店", departments: [] }, { id: "S-2", name: "別店舗", departments: [] }] }));
vi.mock("../api/client", () => ({ api: { me: vi.fn().mockResolvedValue({ userId: "user", permissions: ["data-import"], tenantId: "A", tenantName: "SAMPLE" }), stores: vi.fn().mockResolvedValue(stores), alerts: vi.fn().mockResolvedValue([]), products: vi.fn().mockResolvedValue([]), alertSummary: vi.fn().mockResolvedValue({ sellThroughRate: null, crossRatio: null, productsWithoutCostCount: 0 }), orders: vi.fn().mockResolvedValue([]), vouchers: vi.fn().mockResolvedValue([]) } }));
vi.mock("../alerts/adapter/repository/useAlerts", () => ({ useAlerts: () => ({ rows: [{ id: "A-1", kind: "stagnation", productId: "P-1", storeId: "S-2", status: "未対応" }], products: [{ id: "P-1", name: "別店舗の商品", jan: "J", code: "C", department: "book", condition: "new", price: 1 }], stores, summary: { sellThroughRate: null, crossRatio: null, productsWithoutCostCount: 0 }, setRows: vi.fn(), setProducts: vi.fn() }) }));
vi.mock("../products/adapter/repository/useProducts", () => ({ useProducts: () => ({ rows: [], setRows: vi.fn() }) }));
vi.mock("../stores/adapter/repository/useStores", () => ({ useStores: () => ({ rows: [], setRows: vi.fn() }) }));
vi.mock("../orders/adapter/repository/useOrders", () => ({ useOrders: () => ({ rows: [], products: [], setRows: vi.fn() }) }));
vi.mock("../vouchers/adapter/repository/useVouchers", () => ({ useVouchers: () => ({ rows: [], orders: [], stores: [], setRows: vi.fn() }) }));
import { App } from "../App";

afterEach(() => { location.hash = "#/alerts"; });
describe("current screen in the menu", () => {
  it("marks only the open screen and gives every other menu button the same text colour class", async () => {
    location.hash = "#/vouchers";
    render(<App />);
    await screen.findAllByRole("combobox", { name: "店舗" });
    const menuButtons = screen.getAllByRole("button", { name: "帳票" });
    const mobileButton = menuButtons.find((button) => button.className.includes("shrink-0"))!;
    expect(mobileButton.getAttribute("aria-current")).toBe("page");
    const others = screen.getAllByRole("button", { name: /^(アラート|商品|発注|取り込み)$/ }).filter((button) => button.className.includes("shrink-0"));
    expect(others).toHaveLength(4);
    others.forEach((button) => {
      expect(button.getAttribute("aria-current")).toBeNull();
      expect(button.className).toContain("text-secondary-foreground");
    });
    expect(screen.getAllByRole("button", { name: "帳票" }).filter((button) => button.getAttribute("aria-current") === "page")).toHaveLength(2);
  });
});
