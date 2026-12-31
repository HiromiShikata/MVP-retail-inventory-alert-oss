import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { Order, Product } from "../server/domain/types";

const { transitionOrder } = vi.hoisted(() => ({ transitionOrder: vi.fn() }));
const setRows = vi.fn();
const orderFromStoreA: Order = { id: "O-A", storeId: "S-A", status: "提案", supplier: "仕入先A", createdAt: "2026-12-01", lines: [] };
const orderFromStoreB: Order = { id: "O-B", storeId: "S-B", status: "提案", supplier: "仕入先B", createdAt: "2026-12-02", lines: [] };
const products: Product[] = [];

vi.mock("../api/client", () => ({ api: { transitionOrder } }));
vi.mock("./adapter/repository/useOrders", () => ({
  useOrders: () => ({ rows: [orderFromStoreA, orderFromStoreB], products, setRows, loaded: true, error: null }),
}));

import Orders from "./index";

describe("orders store filtering", () => {
  it("removes a selected order from the detail pane and prevents its transition after the store filter changes", () => {
    const view = render(<Orders storeId="S-A" />);
    fireEvent.click(screen.getByRole("button", { name: /O-A/ }));

    view.rerender(<Orders storeId="S-B" />);

    expect(screen.queryByText("仕入先A")).toBeNull();
    const hiddenOrderTransition = screen.queryByRole("button", { name: "発注済み" });
    if (hiddenOrderTransition) fireEvent.click(hiddenOrderTransition);
    expect(transitionOrder).not.toHaveBeenCalledWith("O-A", "発注済み");
  });
});
