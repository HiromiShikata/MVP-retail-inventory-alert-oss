import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const { alerts, products } = vi.hoisted(() => ({
  alerts: vi.fn(),
  products: vi.fn()
}));

vi.mock("../api/client", () => ({ api: { alerts, products } }));
vi.mock("./adapter/repository/useStores", () => ({
  useStores: () => ({
    rows: [{ id: "S-001", name: "対象店舗", departments: ["book"], departmentDetails: [{ key: "book", name: "本", newStockDays: 3, usedStockDays: 4 }] }],
    setRows: vi.fn()
  })
}));

import Stores from "./index";

describe("stores container alert tab from the API", () => {
  it("lists the store's alerts as product, kind badge and status columns instead of ids", async () => {
    alerts.mockResolvedValue([
      { id: "3b27c67b-43e8-40f5-a635-1d40781f4e68", kind: "shortage-risk", productId: "P-001", storeId: "S-001", status: "未対応" },
      { id: "other-store-alert", kind: "stagnation", productId: "P-001", storeId: "S-002", status: "未対応" }
    ]);
    products.mockResolvedValue([{ id: "P-001", name: "サンプル商品A", jan: "9780000003218" }]);
    render(<Stores storeId="S-001" />);
    fireEvent.click(screen.getByRole("button", { name: "アラート" }));
    await waitFor(() => expect(screen.getByText("サンプル商品A")).toBeTruthy());
    expect(screen.getByText("9780000003218")).toBeTruthy();
    expect(screen.getByText("欠品の恐れ").className).toContain("bg-destructive-soft");
    const alertRow = screen.getByText("サンプル商品A").closest("div")!;
    expect(within(alertRow).getByText("未対応")).toBeTruthy();
    expect(screen.getByRole("columnheader", { name: "種類" })).toBeTruthy();
    expect(alerts).toHaveBeenCalledWith("S-001");
    expect(screen.queryByText(/3b27c67b/)).toBeNull();
    expect(screen.queryByText(/滞留/)).toBeNull();
  });
});
