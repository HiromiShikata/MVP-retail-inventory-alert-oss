import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AlertsPresentation } from "./adapter/presentation";

const products = [
  {
    id: "P-1",
    name: "商品一",
    jan: "J-1",
    code: "C-1",
    department: "本",
    condition: "new",
    price: 100,
    leadTimeDays: 1,
    safetyStock: 1,
    targetStock: 2,
  },
  {
    id: "P-2",
    name: "商品二",
    jan: "J-2",
    code: "C-2",
    department: "本",
    condition: "new",
    price: 100,
    leadTimeDays: 1,
    safetyStock: 1,
    targetStock: 2,
  },
  {
    id: "P-3",
    name: "商品三",
    jan: "J-3",
    code: "C-3",
    department: "本",
    condition: "new",
    price: 100,
    leadTimeDays: 1,
    safetyStock: 1,
    targetStock: 2,
  },
  {
    id: "P-4",
    name: "商品四",
    jan: "J-4",
    code: "C-4",
    department: "本",
    condition: "new",
    price: 100,
    leadTimeDays: 1,
    safetyStock: 1,
    targetStock: 2,
  },
];
const stores = [
  { id: "S-1", name: "店舗一", departments: [] },
  { id: "S-2", name: "店舗二", departments: [] },
];
const rows = [
  {
    id: "shortage-one",
    kind: "shortage-risk" as const,
    productId: "P-1",
    storeId: "S-1",
    status: "未対応" as const,
    stockDays: 2,
    createdAt: "2026-12-18",
  },
  {
    id: "reorder-one",
    kind: "reorder-point-breach" as const,
    productId: "P-1",
    storeId: "S-1",
    status: "未対応" as const,
    stockDays: 3,
    createdAt: "2026-12-18",
  },
  {
    id: "reorder-handled",
    kind: "reorder-point-breach" as const,
    productId: "P-2",
    storeId: "S-1",
    status: "対応済み" as const,
    stockDays: 1,
    createdAt: "2026-12-18",
  },
  {
    id: "shortage-two",
    kind: "shortage-risk" as const,
    productId: "P-3",
    storeId: "S-2",
    status: "未対応" as const,
    stockDays: null,
    createdAt: "2026-12-18",
  },
  {
    id: "stagnation",
    kind: "stagnation" as const,
    productId: "P-4",
    storeId: "S-2",
    status: "未対応" as const,
    stockDays: 4,
    createdAt: "2026-12-18",
  },
];
const commonProps = {
  rows,
  products,
  stores,
  summary: {
    sellThroughRate: null,
    crossRatio: null,
    productsWithoutCostCount: 0,
  },
  onSelect: vi.fn(),
  onUpdate: vi.fn(),
  onCreateOrder: vi.fn(),
  onSavePrice: vi.fn(),
  orderMessage: "",
  priceMessage: "",
  activeTab: "procurement" as const,
  kind: "" as const,
};

describe("AlertsPresentation purchase-now view", () => {
  it("lists selected purchase-now rows and uses their count on the procurement tab", () => {
    render(<AlertsPresentation {...commonProps} listView="purchase-now" />);

    expect(
      screen.getByRole("tab", { name: /仕入れアラート\s*2/ }),
    ).toBeInTheDocument();
    expect(
      screen
        .getAllByRole("button")
        .filter((button) => button.textContent?.includes("商品"))
        .map((button) => button.textContent),
    ).toEqual([
      expect.stringContaining("商品一"),
      expect.stringContaining("商品三"),
    ]);
    expect(screen.getByText(/店舗一/)).toBeInTheDocument();
    expect(screen.getByText(/店舗二/)).toBeInTheDocument();
    expect(screen.queryByText(/商品二/)).toBeNull();
    expect(screen.queryByText(/商品四/)).toBeNull();
  });

  it("keeps all procurement rows when the list view is omitted", () => {
    render(<AlertsPresentation {...commonProps} />);

    expect(
      screen.getByRole("tab", { name: /仕入れアラート\s*4/ }),
    ).toBeInTheDocument();
    expect(
      screen
        .getAllByRole("button")
        .filter((button) => button.textContent?.includes("商品")),
    ).toHaveLength(4);
    expect(screen.getAllByText(/商品一/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/商品二/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/商品三/).length).toBeGreaterThan(0);
    expect(screen.queryByText(/商品四/)).toBeNull();
  });
});
