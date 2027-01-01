import { render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { describe, expect, it, vi } from "vitest";
import type { Alert, Product } from "../server/domain/types";
import { AlertsPresentation } from "./adapter/presentation";

const base = { storeId: "store-1", createdAt: "2026-12-18" };
const rows: Alert[] = [
  { ...base, id: "shortage-1", kind: "shortage-risk", productId: "product-1", status: "未対応" },
];
const products: Product[] = [
  {
    id: "product-1",
    name: "product-1",
    code: "code-1",
    jan: "jan-1",
    department: "本",
    condition: "new",
    price: 100,
    leadTimeDays: 1,
    safetyStock: 1,
    targetStock: 2,
  },
];
const summary = { sellThroughRate: 0.5, crossRatio: 1.5, productsWithoutCostCount: 0 };

const renderPresentation = (extra: Partial<ComponentProps<typeof AlertsPresentation>>) =>
  render(
    <AlertsPresentation
      salesColumnsEnabled
      rows={rows}
      products={products}
      stores={[]}
      summary={summary}
      onSelect={vi.fn()}
      onUpdate={vi.fn()}
      onCreateOrder={vi.fn()}
      onSavePrice={vi.fn()}
      orderMessage=""
      priceMessage=""
      activeTab="procurement"
      onAlertTabChange={vi.fn()}
      kind=""
      onAlertKindChange={vi.fn()}
      {...extra}
    />,
  );

describe("AlertsPresentation table while the alerts are loading", () => {
  it("replaces the header-only table with the loading frame and no column headers", () => {
    renderPresentation({ loaded: false, rows: [] });

    expect(screen.getByRole("status")).toHaveTextContent("読み込み中");
    expect(screen.queryAllByRole("columnheader")).toHaveLength(0);
    expect(screen.queryByText("商品・店舗")).toBeNull();
  });

  it("does not show alert rows while loading even when rows were passed", () => {
    renderPresentation({ loaded: false });

    expect(screen.getByRole("status")).toHaveTextContent("読み込み中");
    expect(screen.queryAllByRole("columnheader")).toHaveLength(0);
    expect(screen.queryByRole("button", { name: /product-1/ })).toBeNull();
  });

  it("keeps the column headers and the alert rows once loaded", () => {
    renderPresentation({ loaded: true });

    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getAllByRole("columnheader").map((item) => item.textContent)).toEqual([
      "在庫日数",
      "直近4週販売数",
      "返品期限",
      "価格",
      "仕入れ額",
      "利益額",
      "状態",
    ]);
    expect(screen.getByText("商品・店舗")).toBeInTheDocument();
  });
});
