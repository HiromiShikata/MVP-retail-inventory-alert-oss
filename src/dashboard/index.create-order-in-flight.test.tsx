import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { DashboardView } from "../api/client";

const { dashboardRepository } = vi.hoisted(() => ({
  dashboardRepository: {
    read: vi.fn(),
    createOrderFromAlert: vi.fn(),
  },
}));

vi.mock("./adapter/repository/dashboardRepository", () => ({ dashboardRepository }));

import Dashboard from "./index";

const data = {
  summary: {
    stock: { productCount: 1, amount: 100 },
    toPurchase: { count: 1, amount: 100, withoutCostCount: 0 },
    stagnant: { count: 0, amount: 0 },
    shortageRisk: { count: 0, profitAmount: 0 },
    productsWithoutCostCount: 0,
  },
  toPurchase: [{
    id: "A-1",
    kind: "reorder-point-breach",
    productId: "P-1",
    storeId: "S-1",
    status: "未対応",
    createdAt: "2026-12-24T00:00:00Z",
    productName: "商品",
    storeName: "店舗",
    stockDays: 2,
    quantity: 1,
    price: 100,
    unitCost: 100,
    purchaseAmount: 100,
    profitAmount: 0,
    stockValueAmount: null,
  }],
  stagnant: [],
} as unknown as DashboardView;

afterEach(() => vi.clearAllMocks());

describe("dashboard order creation", () => {
  it.each([
    { outcome: "success", settle: (resolve: () => void) => resolve() },
    { outcome: "failure", settle: (resolve: () => void, reject: (error: Error) => void) => reject(new Error("create failed")) },
  ])("keeps the create-order button disabled during a pending $outcome request and re-enables it after settlement", async ({ settle }) => {
    dashboardRepository.read.mockResolvedValue(data);
    let resolveRequest!: () => void;
    let rejectRequest!: (error: Error) => void;
    dashboardRepository.createOrderFromAlert.mockImplementation(() => new Promise<void>((resolve, reject) => {
      resolveRequest = resolve;
      rejectRequest = reject;
    }));
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

    render(<Dashboard />);
    const button = await screen.findByRole("button", { name: "発注を作る" });
    fireEvent.click(button);
    fireEvent.click(button);

    expect(button).toBeDisabled();
    expect(dashboardRepository.createOrderFromAlert).toHaveBeenCalledTimes(1);
    settle(resolveRequest, rejectRequest);
    await waitFor(() => expect(button).toBeEnabled());
    consoleError.mockRestore();
  });
});
