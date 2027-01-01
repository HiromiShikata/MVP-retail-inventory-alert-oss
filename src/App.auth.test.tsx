import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("./api/client", () => ({ api: { dashboard: vi.fn().mockResolvedValue({ summary: { stock: { productCount: 0, amount: 0 }, toPurchase: { count: 0, amount: 0, withoutCostCount: 0 }, stagnant: { count: 0, amount: 0 }, shortageRisk: { count: 0, profitAmount: 0 }, productsWithoutCostCount: 0 }, toPurchase: [], stagnant: [] }), me: vi.fn().mockResolvedValue({ userId: "staff", tenantName: "株式会社サンプル" }), stores: vi.fn().mockResolvedValue([]), alerts: vi.fn().mockResolvedValue([]), products: vi.fn().mockResolvedValue([]), alertSummary: vi.fn().mockResolvedValue({ sellThroughRate: null, crossRatio: null, productsWithoutCostCount: 0 }), orders: vi.fn().mockResolvedValue([]), vouchers: vi.fn().mockResolvedValue([]), amountOutlook: vi.fn().mockResolvedValue([]), demandForecast: vi.fn().mockResolvedValue({ trend: { state: "noTerm" }, forecast: { annualDaily: null, regularDaily: null, correction: { state: "noData" }, correctedDaily: null } }) } }));
vi.mock("./alerts/adapter/repository/useAlerts", () => ({ useAlerts: () => ({ rows: [], products: [], stores: [], summary: { sellThroughRate: null, crossRatio: null, productsWithoutCostCount: 0 }, setRows: vi.fn(), setProducts: vi.fn() }) }));
vi.mock("./products/adapter/repository/useProducts", () => ({ useProducts: () => ({ rows: [], setRows: vi.fn() }) }));
vi.mock("./stores/adapter/repository/useStores", () => ({ useStores: () => ({ rows: [], setRows: vi.fn() }) }));
vi.mock("./orders/adapter/repository/useOrders", () => ({ useOrders: () => ({ rows: [], products: [], setRows: vi.fn() }) }));
vi.mock("./vouchers/adapter/repository/useVouchers", () => ({ useVouchers: () => ({ rows: [], orders: [], stores: [], setRows: vi.fn() }) }));
import { App } from "./App";
import { AuthGate } from "./auth";

describe("App hash routing", () => {
  it("replaces the removed overview hash with the dashboard hash", async () => {
    location.hash = "#/overview";
    render(<App />);
    await waitFor(() => expect(location.hash).toBe("#/dashboard"));
  });
});

describe("App logout control", () => {
  it("shows no logout button without a handler and calls the handler when given", async () => {
    const { rerender } = render(<App />);
    expect(screen.queryByRole("button", { name: "ログアウト" })).toBeNull();
    const onLogout = vi.fn();
    rerender(<App onLogout={onLogout} />);
    screen.getByRole("button", { name: "ログアウト" }).click();
    expect(onLogout).toHaveBeenCalledTimes(1);
  });
});

it.each(["alerts", "products", "stores", "orders", "vouchers", "import"])("shows the signed-in tenant label on the %s screen", async (screenName) => {
  location.hash = `#/${screenName}`;
  render(<AuthGate>{logout => <App onLogout={logout} />}</AuthGate>);
  expect(await screen.findByText("株式会社サンプル")).toBeTruthy();
  expect(screen.queryByText("在庫アラート")).toBeNull();
});
