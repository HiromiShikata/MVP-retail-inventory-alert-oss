import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AlertsPresentation } from "./index";

const product = { id: "P-1", name: "商品", jan: "J", code: "C", department: "book", condition: "new", price: 100, leadTimeDays: 1, safetyStock: 1, targetStock: 2 };
const store = { id: "S-1", name: "店舗", departments: [] };
const alert = { id: "A-1", kind: "shortage-risk" as const, productId: "P-1", storeId: "S-1", status: "未対応" as const, createdAt: "2026-12-25", reorderBreakdown: { onHand: 3, inTransit: 0, onOrder: 2, effectiveStock: 5, dailyDemand: 1.2, reviewPeriodDays: 7, leadTimeDays: 7, leadTimeSource: "default" as const, serviceLevel: 0.95, safetyStock: 8.3, reorderPoint: 25.3, targetStock: 33.8, orderQuantity: 29 }, stockCounts: [{ storeId: "S-1", productId: "P-1", countedOn: "2026-12-25", bookQuantity: 3, countedQuantity: 2, difference: -1 }] };

const renderAlerts = (status: "未対応" | "対応中" | "対応済み" = "未対応") => render(<AlertsPresentation rows={[{ ...alert, status }]} products={[product]} stores={[store]} selected={{ ...alert, status }} detailAlert={{ ...alert, status }} summary={{ sellThroughRate: null, crossRatio: null, productsWithoutCostCount: 0, stockoutRate: 0.25 }} onSelect={vi.fn()} onUpdate={vi.fn()} onCreateOrder={vi.fn()} onSavePrice={vi.fn()} orderMessage="" priceMessage="" />);

afterEach(cleanup);

describe("AlertsPresentation stockout and breakdown", () => {
  it("pins the existing alert status controls", () => {
    renderAlerts();
    expect(screen.getByRole("button", { name: "対応中にする" })).toBeVisible();
    expect(screen.getByRole("button", { name: "対応済みにする" })).toBeVisible();
  });

  it("renders the fifth 欠品率 metric and the detail panels", () => {
    renderAlerts();
    expect(screen.getByText("欠品率")).toBeVisible();
    expect(screen.getByText("25%")).toBeVisible();
    expect(screen.getByText("発注点の内訳")).toBeVisible();
    expect(screen.getByText("棚卸差異")).toBeVisible();
  });

  it("places the breakdown panels below the alert detail panel", () => {
    renderAlerts();
    const detailPanel = screen
      .getByRole("button", { name: "対応中にする" })
      .closest("div.border-border");
    const breakdownPanel = screen
      .getByRole("heading", { name: "発注点の内訳" })
      .closest("div.border-border");
    const stockoutPanel = screen
      .getByRole("heading", { name: "棚卸差異" })
      .closest("div.border-border");

    expect(detailPanel).not.toBeNull();
    expect(breakdownPanel).not.toBeNull();
    expect(stockoutPanel).not.toBeNull();
    expect(
      detailPanel!.compareDocumentPosition(breakdownPanel!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      breakdownPanel!.compareDocumentPosition(stockoutPanel!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("keeps both panels when the selected alert status changes", () => {
    const view = renderAlerts();
    view.rerender(<AlertsPresentation rows={[{ ...alert, status: "対応済み" }]} products={[product]} stores={[store]} selected={{ ...alert, status: "対応済み" }} detailAlert={{ ...alert, status: "対応済み" }} summary={{ sellThroughRate: null, crossRatio: null, productsWithoutCostCount: 0, stockoutRate: null }} onSelect={vi.fn()} onUpdate={vi.fn()} onCreateOrder={vi.fn()} onSavePrice={vi.fn()} orderMessage="" priceMessage="" />);
    expect(screen.getByText("発注点の内訳")).toBeVisible();
    expect(screen.getByText("棚卸差異")).toBeVisible();
  });
});
