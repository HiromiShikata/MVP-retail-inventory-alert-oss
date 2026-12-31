import { fireEvent, render, screen, within } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import ProductsPresentation from "./index";
import { outlookFor, outlookPointsFor } from "../../../server/domain/amountOutlook";
import { forecastDailyDemand } from "../../../server/domain/demandPlanning";
import type { ProductAmountOutlookState } from "../repository/useAmountOutlook";

const ProductsAsOfPresentation = ProductsPresentation as unknown as React.ComponentType<
  Record<string, unknown>
>;

const product = {
  id: "household",
  name: "洗剤",
  measure: "household_spending",
  unit: "yen",
  forecastPeriod: "2025-07〜2025-09",
  actualPeriod: "2025-10〜2025-12",
  forecast: 123,
  actual: 148.461,
  asOfActual: 436,
  recent4WeeksSales: 0,
  previous4WeeksSales: 0,
};

const outlookRows = [
  { period: "2025-06", value: 436 },
  { period: "2025-07", value: 440 },
  { period: "2025-08", value: 450 },
  { period: "2025-09", value: 470 },
];

const selectedOutlookMethod = forecastDailyDemand(
  outlookRows.filter((row) => row.period <= "2025-06").map((row) => row.value),
).method;

const selectedOutlook = {
  status: "loaded" as const,
  view: {
    productId: product.id,
    measure: "household_spending" as const,
    unit: "yen" as const,
    asOf: "2025-06-30",
    outlook: { ...outlookFor(outlookRows, "2025-06-30"), method: selectedOutlookMethod },
    points: outlookPointsFor(outlookRows, "2025-06-30"),
  },
};

const renderProducts = (selected: typeof product | null) =>
  render(
    <ProductsAsOfPresentation
      rows={[product]}
      selected={selected}
      onSelect={() => undefined}
      asOf="2025-06-30"
      timePointEnabled
    />,
  );

const StatefulProductsPresentation = () => {
  const [selected, setSelected] = useState<typeof product | null>(null);

  return (
    <ProductsAsOfPresentation
      rows={[product]}
      selected={selected}
      onSelect={setSelected}
      asOf="2025-06-30"
      timePointEnabled
    />
  );
};

const outlookWithMethodFor = (rows: readonly { period: string; value: number }[]) => {
  const history = rows.filter((row) => row.period <= "2025-06").map((row) => row.value);
  return {
    ...outlookFor(rows, "2025-06-30"),
    method: forecastDailyDemand(history).method,
  };
};

describe("products time-point presentation", () => {
  it("does not render a product detail when no product is selected", () => {
    renderProducts(null);

    expect(screen.queryByText("月別支出")).not.toBeInTheDocument();
  });

  it("renders the selected product detail alone, without the list table", () => {
    renderProducts(product);

    const detail = screen.getByText(/月別支出（円）/).closest("section");
    expect(detail).toBeInTheDocument();
    expect(screen.queryByRole("columnheader", { name: "商品" })).toBeNull();
  });

  it("renders the detail after selecting a product row", () => {
    render(<StatefulProductsPresentation />);

    fireEvent.click(screen.getByRole("button", { name: /洗剤/ }));

    expect(screen.getByText(/月別支出（円）/)).toBeInTheDocument();
  });

  it("renders the as-of list header and each row's unit", () => {
    renderProducts(null);

    expect(screen.getByRole("columnheader", { name: "2025-06 実績" })).toBeInTheDocument();
    expect(screen.getByRole("row", { name: /洗剤/ })).toHaveTextContent("436 円");
  });

  it("renders the as-of detail table, forecast method, and source note", () => {
    render(
      <ProductsAsOfPresentation
        rows={[product]}
        selected={product}
        selectedOutlook={selectedOutlook}
        onSelect={() => undefined}
        asOf="2025-06-30"
        timePointEnabled
      />,
    );

    const detailTable = screen.getByRole("columnheader", { name: "期間" }).closest("table");
    expect(detailTable).toBeInTheDocument();
    expect(detailTable ? within(detailTable).getAllByRole("row") : []).toHaveLength(2);
    expect(detailTable ? within(detailTable).getAllByRole("cell")[0]?.textContent : "").toBe("2025-07〜09");
    expect(document.querySelectorAll("p")).toHaveLength(2);
    expect(document.querySelectorAll("p").item(1)).toHaveTextContent(
      `予測の方法: 時点までの月次の値に需要予測（${selectedOutlookMethod.toUpperCase()}）を当てた月あたりの値。予測期間は2025-07〜2026-06。差(%)＝(実績−予測)÷予測×100。出典: 総務省 家計調査。`,
    );
  });

  it("keeps the origin detail markup when the server supplies asOf while the flag is off", () => {
    render(
      <ProductsAsOfPresentation
        rows={[product]}
        selected={product}
        selectedOutlook={selectedOutlook}
        onSelect={() => undefined}
        asOf="2025-06-30"
        timePointEnabled={false}
      />,
    );

    expect(screen.getByRole("heading", { name: "洗剤" })).toHaveTextContent(/^洗剤$/);
    expect(screen.getByText("2025-06 時点")).toBeInTheDocument();
    const detailChart = screen.getAllByRole("img", { name: "予測と実績の推移" }).at(-1);
    expect(detailChart?.querySelector("line[x1='0'][y1='160'][x2='480'][y2='160']")).toBeInTheDocument();
    expect(detailChart?.querySelector("line[aria-label='y-gridline']")).not.toBeInTheDocument();
    const detailTable = screen.getAllByRole("table").at(-1) as HTMLElement;
    expect(within(detailTable).getAllByRole("row")).toHaveLength(4);
    expect(within(detailTable).getByRole("cell", { name: "2025-07" })).toBeInTheDocument();
  });

  it.each([
    { method: "ses", rows: outlookRows, forecastPeriodSentence: "予測期間は2025-07〜2026-06。" },
    {
      method: "tsb",
      forecastPeriodSentence: "",
      rows: [
        { period: "2025-03", value: 0 },
        { period: "2025-04", value: 0 },
        { period: "2025-05", value: 436 },
        { period: "2025-06", value: 0 },
      ],
    },
  ] as const)("names the $method forecast method in the past as-of detail", ({ method, rows, forecastPeriodSentence }) => {
    const outlook = outlookWithMethodFor(rows);

    expect(outlook.method).toBe(method);
    render(
      <ProductsAsOfPresentation
        rows={[product]}
        selected={product}
        selectedOutlook={{
          ...selectedOutlook,
          view: {
            ...selectedOutlook.view,
            outlook,
            points: outlookPointsFor(rows, "2025-06-30"),
          },
        } as typeof selectedOutlook}
        onSelect={() => undefined}
        asOf="2025-06-30"
        timePointEnabled
      />,
    );

    expect(document.querySelectorAll("p")).toHaveLength(2);
    expect(document.querySelectorAll("p").item(1)).toHaveTextContent(
      `予測の方法: 時点までの月次の値に需要予測（${method.toUpperCase()}）を当てた月あたりの値。${forecastPeriodSentence}差(%)＝(実績−予測)÷予測×100。出典: 総務省 家計調査。`,
    );
  });

  it.each([
    ...(["loading", "none"] as const).flatMap((status) => [
      {
        status,
        product: { ...product, id: "commercial", measure: "store_sales_amount", unit: "million_yen" },
        source: "経済産業省 商業動態統計",
      },
      {
        status,
        product: { ...product, id: "household", measure: "household_spending", unit: "yen" },
        source: "総務省 家計調査",
      },
    ]),
  ] as const)("names the $source source while the outlook is $status", ({ status, product: sourceProduct, source }) => {
    render(
      <ProductsAsOfPresentation
        rows={[sourceProduct]}
        selected={sourceProduct}
        selectedOutlook={{ status }}
        onSelect={() => undefined}
        asOf="2025-06-30"
        timePointEnabled
      />,
    );

    expect(document.querySelectorAll("p")).toHaveLength(2);
    expect(document.querySelectorAll("p").item(1)).toHaveTextContent(
      `予測の方法: 時点までの月次の値に需要予測（−）を当てた月あたりの値。差(%)＝(実績−予測)÷予測×100。出典: ${source}。`,
    );
    expect(screen.queryByText(/予測期間は/)).not.toBeInTheDocument();
    if (status === "loading") {
      expect(screen.queryByText(/直近12か月の季節性/)).not.toBeInTheDocument();
    }
    if (source === "経済産業省 商業動態統計") {
      expect(screen.queryByText(/総務省 家計調査/)).not.toBeInTheDocument();
    }
  });

  it("uses the selected product's list outlook measure and unit for the as-of detail source", () => {
    const commercialProduct = { ...product, id: "commercial", measure: undefined, unit: undefined };
    render(
      <ProductsAsOfPresentation
        rows={[commercialProduct]}
        selected={commercialProduct}
        outlookByProductId={{
          commercial: {
            productId: "commercial",
            measure: "store_sales_amount",
            unit: "million_yen",
            outlook: { ...outlookFor(outlookRows, "2025-06-30") },
          },
        }}
        selectedOutlook={{ status: "loading" }}
        onSelect={() => undefined}
        asOf="2025-06-30"
        timePointEnabled
      />,
    );

    expect(screen.getByText(/月別販売額/)).toBeInTheDocument();
    expect(document.querySelectorAll("p")).toHaveLength(2);
    expect(document.querySelectorAll("p").item(1)).toHaveTextContent(
      "予測の方法: 時点までの月次の値に需要予測（−）を当てた月あたりの値。差(%)＝(実績−予測)÷予測×100。出典: 経済産業省 商業動態統計。",
    );
    expect(screen.queryByText(/予測期間は/)).not.toBeInTheDocument();
  });

  it.each([
    { state: "loading", selectedOutlook: { status: "loading" } },
    {
      state: "loaded-with-method-null",
      selectedOutlook: {
        ...selectedOutlook,
        view: {
          ...selectedOutlook.view,
          outlook: { ...selectedOutlook.view.outlook, method: null },
        },
      },
    },
  ] as const)("does not render the fixed forecast method fallback in the $state state", ({ selectedOutlook: state }) => {
    render(
      <ProductsAsOfPresentation
        rows={[product]}
        selected={product}
        selectedOutlook={state as ProductAmountOutlookState}
        onSelect={() => undefined}
        asOf="2025-06-30"
        timePointEnabled
      />,
    );

    expect(document.body).not.toHaveTextContent("直近12か月の季節性");
  });
});
