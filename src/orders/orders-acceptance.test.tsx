import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Order, Product } from "../server/domain/types";
import Orders from "./index";

const { apiMock, gates } = vi.hoisted(() => {
  let resolveOrders: (value: Order[]) => void = () => {};
  let resolveProducts: (value: Product[]) => void = () => {};
  return {
    apiMock: {
      orders: vi.fn(),
      products: vi.fn(),
      transitionOrder: vi.fn(),
    },
    gates: {
      defer: () => {
        apiMock.orders.mockReturnValue(new Promise<Order[]>((resolve) => { resolveOrders = resolve; }));
        apiMock.products.mockReturnValue(new Promise<Product[]>((resolve) => { resolveProducts = resolve; }));
      },
      resolveEmpty: () => {
        resolveOrders([]);
        resolveProducts([]);
      },
    },
  };
});

vi.mock("../api/client", () => ({ api: apiMock }));

const order: Order = {
  id: "O-001",
  storeId: "S-001",
  status: "提案",
  supplier: "仕入先",
  createdAt: "2026-12-01",
  lines: [],
};

const product: Product = {
  id: "P-001",
  name: "商品",
  code: "C-001",
  jan: "4900000000000",
  department: "book",
  condition: "new",
  price: 100,
  leadTimeDays: 1,
  safetyStock: 1,
  targetStock: 1,
};

afterEach(() => vi.clearAllMocks());

describe("orders acceptance behavior", () => {
  it("shows loading placeholders instead of an empty header-only grid", () => {
    gates.defer();
    render(<Orders />);

    expect(screen.getAllByTestId("loading-placeholder").length).toBeGreaterThan(0);
    expect(screen.queryByRole("columnheader", { name: "発注日" })).toBeNull();
  });

  it("shows the empty-order message after loading zero rows", async () => {
    gates.defer();
    render(<Orders />);
    gates.resolveEmpty();

    expect(await screen.findByText("発注はありません")).toBeVisible();
    expect(screen.queryByText("O-001")).toBeNull();
  });

  it("lists loaded orders and their lines in the selected order panel", async () => {
    apiMock.orders.mockResolvedValue([{ ...order, lines: [{ productId: product.id, quantity: 2, unitPrice: 100 }] }]);
    apiMock.products.mockResolvedValue([product]);
    render(<Orders />);

    expect(await screen.findByText("O-001")).toBeVisible();
    expect(screen.getByText("商品 × 2")).toBeVisible();
    expect(screen.getByRole("button", { name: "発注済み" })).toBeVisible();
  });

  it("shows the permission error and removes loading when the orders request fails", async () => {
    const rejected = Promise.reject(new Error("権限がありません"));
    rejected.catch(() => {});
    apiMock.orders.mockReturnValue(rejected);
    apiMock.products.mockResolvedValue([]);
    render(<Orders />);

    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("権限がありません"));
    expect(screen.queryByTestId("loading-placeholder")).toBeNull();
  });
});
