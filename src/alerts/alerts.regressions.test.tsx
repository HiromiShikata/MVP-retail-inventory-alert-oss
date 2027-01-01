import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AlertsPresentation } from "./adapter/presentation";

const alert = {
  id: "alert-1",
  productId: "P-1",
  storeId: "S-1",
  kind: "shortage-risk" as const,
  status: "未対応" as const,
  stockDays: 3,
  createdAt: "2026-12-18",
};

const props = {
  rows: [alert],
  products: [{ id: "P-1", name: "サンプル商品A", jan: "4900000000001", code: "P001", department: "stationery", condition: "new", price: 6900, leadTimeDays: 2, safetyStock: 3, targetStock: 8, recent4WeeksSales: 28, previous4WeeksSales: 28 }],
  stores: [{ id: "S-1", name: "サンプル店舗A", departments: [] }],
  summary: { sellThroughRate: 0.4, crossRatio: 1.2, productsWithoutCostCount: 0, stockoutRate: 0.1 },
  onSelect: vi.fn(),
  onUpdate: vi.fn(),
  onCreateOrder: vi.fn(),
  onSavePrice: vi.fn(),
  orderMessage: "",
  priceMessage: "",
};

describe("alerts responsive regression coverage", () => {
  it("labels recent four-week sales in the mobile alert row", () => {
    render(<AlertsPresentation {...props} salesColumnsEnabled selected={alert} />);
    const row = document.querySelector("button.grid");
    const labels = [...(row?.children[3].querySelectorAll("small") ?? [])].map((label) => label.textContent);
    expect(labels).toContain("直近4週販売数");
    expect(labels).not.toContain("直近4週販売数:");
  });
});
