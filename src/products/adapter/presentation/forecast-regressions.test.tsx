import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import ProductsPresentation from "./index";

const product = {
  id: "P-003",
  name: "サンプル商品B",
  jan: "4900000000003",
  code: "P003",
  department: "game",
  condition: "used",
  price: 6900,
  stock: 51,
  leadTimeDays: 2,
  safetyStock: 3,
  targetStock: 8,
};

const outlook = {
  method: "ses" as const,
  lastPeriod: "2026-10",
  forecastPeriods: ["2026-11", "2026-12", "2027-01"],
  latestActual: 28,
  forecastPerMonth: 30,
  forecastTotal: 90,
  actualTotal: 84,
  differenceRate: -6.7,
};

describe("product forecast regression coverage", () => {
  it("uses the selected product outlook row measure and unit for the monthly panel", () => {
    render(
      <ProductsPresentation
        rows={[product]}
        selected={product}
        onSelect={() => {}}
        timePointEnabled
        outlookByProductId={{
          [product.id]: {
            productId: product.id,
            measure: "sales_quantity",
            unit: "piece",
            outlook,
          },
        }}
        selectedOutlook={{
          status: "loaded",
          view: {
            productId: product.id,
            measure: "sales_quantity",
            unit: "piece",
            asOf: "2026-10-31",
            outlook,
            points: [
              { period: "2026-10", actual: 28, forecast: null, actualAfter: null },
              { period: "2026-11", actual: null, forecast: 30, actualAfter: null },
            ],
          },
        }}
      />,
    );

    expect(screen.getByRole("heading", { name: /月別販売数量（個）/ })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "予測（個）" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "実績（個）" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: /月別支出（円）/ })).not.toBeInTheDocument();
  });
});
