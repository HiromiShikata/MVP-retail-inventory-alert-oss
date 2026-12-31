import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DashboardPanel } from "./DashboardPanel";
import { formatYen } from "../../../lib/money";
import type { DashboardView } from "../../../api/client";

const alert = {
  id: "A-1",
  kind: "reorder-point-breach",
  productId: "P-1",
  storeId: "S-1",
  status: "未対応",
  createdAt: "2026-12-24T00:00:00Z",
  productName: "テスト商品",
  storeName: "テスト店舗",
  stockDays: 2.5,
  quantity: 6,
  price: 500,
  unitCost: 300,
  purchaseAmount: 1800,
  profitAmount: 1200,
  stockValueAmount: null,
} as unknown as DashboardView["toPurchase"][number];

const data: DashboardView = {
  summary: {
    stock: { productCount: 2, amount: 9000 },
    toPurchase: { count: 1, amount: 1800, withoutCostCount: 0 },
    stagnant: { count: 0, amount: 0 },
    shortageRisk: { count: 1, profitAmount: 1200 },
    productsWithoutCostCount: 3,
  },
  toPurchase: [alert],
  stagnant: [],
};

describe("formatYen", () => {
  it.each([
    { value: null, expected: "－" },
    { value: 0, expected: "¥0" },
    { value: 1234.4, expected: "¥1,234" },
  ])("formats $value as $expected", ({ value, expected }) => {
    expect(formatYen(value)).toBe(expected);
  });
});

describe("DashboardPanel", () => {
  it("shows the four summary cards with counts and money, and the products without cost", () => {
    render(<DashboardPanel data={data} onCreateOrder={vi.fn()} />);
    const summary = screen.getByRole("region", { name: "サマリー" });
    expect(summary).toHaveTextContent("在庫");
    expect(summary).toHaveTextContent("2品目");
    expect(summary).toHaveTextContent("在庫金額 ¥9,000");
    expect(summary).toHaveTextContent("1件仕入れ額 ¥1,800");
    expect(summary).toHaveTextContent("見込み利益 ¥1,200");
    expect(screen.getByText(/原価の無い品目 3 件/)).toBeInTheDocument();
  });

  it("lists the purchases due now with their amounts and creates an order from the row", () => {
    const onCreateOrder = vi.fn();
    render(<DashboardPanel data={data} onCreateOrder={onCreateOrder} />);
    expect(screen.getByRole("region", { name: "今日やること" })).toHaveTextContent("仕入れ額 ¥1,800");
    screen.getByRole("button", { name: "発注を作る" }).click();
    expect(onCreateOrder).toHaveBeenCalledWith("A-1");
  });

  it("shows at most five purchase rows and links to every purchase alert", () => {
    const many = Array.from({ length: 7 }, (_, index) => ({ ...alert, id: `A-${index}`, productName: `商品${index}` }));
    render(<DashboardPanel data={{ ...data, toPurchase: many as DashboardView["toPurchase"] }} onCreateOrder={vi.fn()} />);
    expect(screen.getAllByRole("button", { name: "発注を作る" })).toHaveLength(5);
    expect(screen.getByRole("link", { name: "仕入れアラートをすべて見る（7 件）" })).toHaveAttribute("href", "#/alerts?tab=procurement&view=purchase-now");
  });
});
