import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import ProductsPresentation from "./index";
import { outlookFor, outlookPointsFor } from "../../../server/domain/amountOutlook";
import type { ProductAmountOutlookState } from "../repository/useAmountOutlook";

const ProductsAsOfPresentation = ProductsPresentation as unknown as React.ComponentType<
  Record<string, unknown>
>;

const product = {
  id: "other-toys",
  name: "他の玩具",
  condition: "new",
  measure: "household_spending",
  unit: "yen",
  forecastPeriod: "2025-07〜2025-09",
  actualPeriod: "2025-07〜2025-09",
  forecast: 1425,
  actual: 1720,
  asOfActual: 436,
};

const outlookRows = [
  { period: "2025-06", value: 436 },
  { period: "2025-07", value: 440 },
  { period: "2025-08", value: 450 },
  { period: "2025-09", value: 470 },
];

const selectedOutlook: ProductAmountOutlookState = {
  status: "loaded",
  view: {
    productId: product.id,
    measure: "household_spending",
    unit: "yen",
    asOf: "2025-06-30",
    outlook: { ...outlookFor(outlookRows, "2025-06-30"), method: "ses" },
    points: outlookPointsFor(outlookRows, "2025-06-30"),
  },
} as ProductAmountOutlookState;

const renderAsOfProducts = () =>
  render(
    <ProductsAsOfPresentation
      rows={[product]}
      selected={product}
      onSelect={() => undefined}
      selectedOutlook={selectedOutlook}
      asOf="2025-06-30"
      timePointEnabled
    />,
  );

describe("products as of a time point, selected product detail", () => {
  it("shows the condition as its label, not the raw code", () => {
    renderAsOfProducts();

    expect(screen.getByText("取引条件 新品")).toBeInTheDocument();
    expect(screen.queryByText("取引条件 new")).not.toBeInTheDocument();
  });

  it("shows the selected product detail alone at full width, without the product list", () => {
    renderAsOfProducts();

    const detail = screen.getByRole("region", { name: "商品詳細" });
    expect(screen.queryByRole("columnheader", { name: "商品" })).toBeNull();
    expect(detail.closest(".grid")).toBeNull();
    expect(document.querySelector("[class*='xl:grid-cols']")).toBeNull();
  });

  it("shows the product list alone at full width when no product is selected", () => {
    render(
      <ProductsAsOfPresentation
        rows={[product]}
        onSelect={() => undefined}
        selectedOutlook={{ status: "none" }}
        asOf="2025-06-30"
        timePointEnabled
      />,
    );

    expect(screen.getByRole("columnheader", { name: "商品" })).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "商品詳細" })).toBeNull();
    expect(document.querySelector("[class*='xl:grid-cols']")).toBeNull();
  });
});
