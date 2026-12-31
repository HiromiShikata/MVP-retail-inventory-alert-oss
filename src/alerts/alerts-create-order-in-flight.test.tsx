import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Alert, Product } from "../server/domain/types";

const { api, useAlerts } = vi.hoisted(() => {
  const rows: Alert[] = [
    { id: "alert-1", kind: "shortage-risk", productId: "product-1", storeId: "store-1", status: "未対応", createdAt: "2026-12-18" },
    { id: "alert-2", kind: "reorder-point-breach", productId: "product-2", storeId: "store-1", status: "未対応", createdAt: "2026-12-18" },
  ];
  const products: Product[] = rows.map((row) => ({
    id: row.productId,
    name: row.productId,
    code: row.productId,
    jan: row.productId,
    department: "本",
    condition: "new",
    price: 100,
    leadTimeDays: 1,
    safetyStock: 1,
    targetStock: 2,
  }));
  return {
    api: {
      alerts: vi.fn().mockResolvedValue(rows),
      products: vi.fn().mockResolvedValue(products),
      stores: vi.fn().mockResolvedValue([]),
      alertSummary: vi.fn().mockResolvedValue({ sellThroughRate: null, crossRatio: null, productsWithoutCostCount: 0 }),
      updateAlert: vi.fn(),
      createOrderFromAlert: vi.fn(),
      updateProductPrice: vi.fn(),
    },
    useAlerts: vi.fn(() => ({
      rows,
      products,
      stores: [],
      summary: { sellThroughRate: null, crossRatio: null, productsWithoutCostCount: 0 },
      countsLoaded: true,
      referencesLoaded: true,
      loadFailed: false,
      setRows: vi.fn(),
      setProducts: vi.fn(),
    })),
  };
});

vi.mock("./adapter/repository/useAlerts", () => ({ useAlerts }));
vi.mock("../api/client", () => ({ api }));

import Alerts from "./index";

const orderButton = () => screen.getByRole("button", { name: "発注を作成" });

beforeEach(() => {
  window.history.replaceState({}, "", "/#/alerts");
});

afterEach(() => {
  vi.clearAllMocks();
});

describe("alerts order creation", () => {
  it.each([
    { outcome: "success", result: { id: "order-1" }, message: "発注 order-1 を作成しました" },
    { outcome: "failure", result: new Error("create failed"), message: "通信に失敗しました" },
  ])("shows the existing $outcome message", async ({ result, message }) => {
    api.createOrderFromAlert.mockImplementationOnce(() =>
      result instanceof Error ? Promise.reject(result) : Promise.resolve(result),
    );

    render(<Alerts />);
    fireEvent.click(orderButton());

    expect(await screen.findByRole("status")).toHaveTextContent(message);
  });

  it.each([
    { outcome: "success", settle: (resolve: (value: { id: string }) => void) => resolve({ id: "order-1" }) },
    { outcome: "failure", settle: (_resolve: (value: { id: string }) => void, reject: (error: Error) => void) => reject(new Error("create failed")) },
  ])("disables only the selected alert order button during a pending $outcome request and re-enables it after settlement", async ({ settle }) => {
    let resolveRequest!: (value: { id: string }) => void;
    let rejectRequest!: (error: Error) => void;
    api.createOrderFromAlert.mockImplementationOnce(() => new Promise((resolve, reject) => {
      resolveRequest = resolve;
      rejectRequest = reject;
    }));

    render(<Alerts />);
    const firstAlert = screen.getByRole("button", { name: /product-1/ });
    fireEvent.click(firstAlert);
    const firstOrderButton = orderButton();
    fireEvent.click(firstOrderButton);
    fireEvent.click(firstOrderButton);

    expect(firstOrderButton).toBeDisabled();
    expect(api.createOrderFromAlert).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole("button", { name: /product-2/ }));
    const secondOrderButton = orderButton();
    expect(secondOrderButton).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: /product-1/ }));
    expect(orderButton()).toBeDisabled();

    settle(resolveRequest, rejectRequest);
    await waitFor(() => expect(orderButton()).toBeEnabled());
  });
});
