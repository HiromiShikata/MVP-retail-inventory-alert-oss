import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ProductDetailPanel } from "./ProductDetailPanel";
import { addMonths } from "../../../server/domain/amountOutlook";

describe("ProductDetailPanel", () => {
  const detailPoints = Array.from({ length: 142 }, (_, index) => {
    const year = 2015 + Math.floor(index / 12);
    const month = String((index % 12) + 1).padStart(2, "0");
    const period = `${year}-${month}`;
    return {
      period,
      value: 100,
      series: index < 126 ? "actual-before" : index < 138 ? "forecast" : "actual-after",
    };
  });

  it("renders the selected household product detail with its chart below the list content", () => {
    render(
      <ProductDetailPanel
        product={{ id: "household", name: "洗剤", measure: "household_spending", unit: "yen" }}
        points={[]}
        timePointEnabled
      />,
    );

    expect(screen.getByText("商品 洗剤")).toBeInTheDocument();
    expect(screen.getByText("月別支出")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "予測と実績の推移" })).toBeInTheDocument();
  });

  it("shows the product's recent four-week sales and the difference from the previous four weeks", () => {
    render(
      <ProductDetailPanel
        product={{ id: "P-003", name: "サンプル商品A", measure: "store_sales_amount", unit: "million_yen", recent4WeeksSales: 168, previous4WeeksSales: 162 }}
        points={[]}
      />,
    );

    expect(screen.getByText(/直近4週販売数 168/)).toBeInTheDocument();
    expect(screen.getByText("+6")).toBeInTheDocument();
  });

  it("renders the commercial product detail with the commercial measure label", () => {
    render(
      <ProductDetailPanel
        product={{ id: "commercial", name: "飲料", measure: "store_sales_amount", unit: "million_yen" }}
        points={[]}
      />,
    );

    expect(screen.getByText("月別販売額")).toBeInTheDocument();
    expect(screen.queryByText("月別支出")).not.toBeInTheDocument();
  });

  it("renders the past as-of outlook marker, legend, forecast table, method and source", () => {
    const props = {
      product: { id: "household", name: "他の玩具", measure: "household_spending", unit: "yen", recent4WeeksSales: 0, previous4WeeksSales: 0 },
      asOf: "2025-06-30",
      points: detailPoints,
      outlook: {
        forecastPeriod: "2025-07〜09",
        forecastPeriods: ["2025-07", "2025-08", "2025-09"],
        forecastTotal: 1320,
        actualTotal: 1290,
        differenceRate: -2.3,
      },
      forecastMethod: "直近12か月の季節性",
      source: "総務省 家計調査",
      timePointEnabled: true,
    } as unknown as Parameters<typeof ProductDetailPanel>[0];
    render(<ProductDetailPanel {...props} />);

    expect(screen.getByText("時点 2025-06")).toBeInTheDocument();
    expect(screen.getByText("実績（時点まで）")).toBeInTheDocument();
    expect(screen.getByText("当時の予測")).toBeInTheDocument();
    expect(screen.getByText("実績（その後）")).toBeInTheDocument();
    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.getAllByRole("columnheader").map((header) => header.textContent)).toEqual([
      "期間",
      expect.stringMatching(/^予測/),
      expect.stringMatching(/^実績/),
      "差(%)",
    ]);
    const footnotes = Array.from(document.querySelectorAll("p"));
    expect(footnotes).toHaveLength(2);
    expect(footnotes.at(-1)).toHaveTextContent(
      "予測の方法: 時点までの月次の値に需要予測（直近12か月の季節性）を当てた月あたりの値。予測期間は2025-07〜2026-06。差(%)＝(実績−予測)÷予測×100。出典: 総務省 家計調査。",
    );
    const chart = screen.getAllByRole("img", { name: "予測と実績の推移" }).at(-1);
    expect(chart?.querySelector("polyline[aria-label='実績（時点まで）']")?.getAttribute("stroke-dasharray")).toBeNull();
    expect(chart?.querySelector("polyline[aria-label='当時の予測']")?.getAttribute("stroke-dasharray")).toBe("6 4");
    expect(chart?.querySelector("polyline[aria-label='実績（その後）']")?.getAttribute("stroke-dasharray")).toBeNull();
  });

  it.each([
    {
      name: "without later actuals",
      points: [
        { period: "2025-06", actual: 436, forecast: null, actualAfter: null },
        { period: "2025-07", actual: null, forecast: 440, actualAfter: null },
        { period: "2025-08", actual: null, forecast: 450, actualAfter: null },
      ],
      expectedForecastPeriod: false,
    },
    {
      name: "with a later actual",
      points: [
        { period: "2025-06", actual: 436, forecast: null, actualAfter: null },
        { period: "2025-07", actual: null, forecast: 440, actualAfter: null },
        { period: "2025-08", actual: null, forecast: 450, actualAfter: 448 },
      ],
      expectedForecastPeriod: true,
    },
  ])("renders the forecast period sentence only when later actuals exist: $name", ({ points, expectedForecastPeriod }) => {
    render(
      <ProductDetailPanel
        product={{ id: "household", name: "他の玩具", measure: "household_spending", unit: "yen" }}
        asOf="2025-06-30"
        points={points}
        outlook={{ forecastPeriods: ["2025-07", "2025-08"] }}
        forecastMethod="SES"
        source="総務省 家計調査"
        timePointEnabled
      />,
    );

    expect(screen.queryAllByText(/予測期間は/)).toHaveLength(expectedForecastPeriod ? 1 : 0);
  });

  it("keeps the origin as-of markup when no time-point flag is supplied", () => {
    render(
      <ProductDetailPanel
        product={{ id: "household", name: "他の玩具", measure: "household_spending", unit: "yen" }}
        asOf="2025-06-30"
        points={[
          { period: "2025-06", actual: 436, forecast: null, actualAfter: null },
          { period: "2025-07", actual: null, forecast: 440, actualAfter: null },
        ]}
        outlook={{ forecastPeriods: ["2025-07"], forecastTotal: 440, actualTotal: null, differenceRate: null }}
      />,
    );

    expect(screen.getByRole("heading", { name: "他の玩具" })).toHaveTextContent(/^他の玩具$/);
    expect(screen.getByText("2025-06 時点")).toBeInTheDocument();
    const chart = screen.getByRole("img", { name: "予測と実績の推移" });
    expect(chart.querySelector("line[x1='0'][y1='160'][x2='480'][y2='160']")).toBeInTheDocument();
    expect(chart.querySelector("line[aria-label='y-gridline']")).not.toBeInTheDocument();
    expect(screen.getByRole("table")).toBeInTheDocument();
  });

  it("shows the measure and covered period in the detail heading", () => {
    render(
      <ProductDetailPanel
        product={{ id: "household", name: "他の玩具", measure: "household_spending", unit: "yen" }}
        points={detailPoints as unknown as Parameters<typeof ProductDetailPanel>[0]["points"]}
        asOf="2025-06-30"
        timePointEnabled
        outlook={{ forecastTotal: 300, actualTotal: 360, differenceRate: 20, forecastPeriods: [] }}
      />,
    );

    expect(screen.getByText("月別支出（円） 2015-01〜2026-10")).toBeInTheDocument();
    expect(screen.queryByText("2025-06 時点")).not.toBeInTheDocument();
  });

  it("renders the forecast table for the latest detail as well as an as-of detail", () => {
    render(
      <ProductDetailPanel
        product={{ id: "household", name: "他の玩具", measure: "household_spending", unit: "yen" }}
        points={detailPoints as unknown as Parameters<typeof ProductDetailPanel>[0]["points"]}
        timePointEnabled
        outlook={{
          lastPeriod: "2025-06",
          forecastPeriods: ["2025-07", "2025-08", "2025-09"],
          forecastTotal: 1320,
          actualTotal: 1290,
          differenceRate: -2.3,
          method: "ses",
        }}
      />,
    );
    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.getAllByRole("columnheader").map((header) => header.textContent)).toEqual([
      "期間",
      "予測（円）",
      "実績（円）",
      "差(%)",
    ]);
    expect(screen.getAllByRole("row")).toHaveLength(2);
    expect(screen.getAllByRole("cell").map((cell) => cell.textContent)).toEqual([
      "2025-07〜09", "1,320", "1,290", "-2.3",
    ]);
  });

  it("renders the latest detail with the covered period and twelve-month forecast", () => {
    render(
      <ProductDetailPanel
        product={{ id: "household", name: "他の玩具", measure: "household_spending", unit: "yen" }}
        points={detailPoints as unknown as Parameters<typeof ProductDetailPanel>[0]["points"]}
        timePointEnabled
        outlook={{ forecastTotal: 300, actualTotal: 360, differenceRate: 20, forecastPeriods: Array.from({ length: 12 }, (_, index) => addMonths("2025-06", index + 1)) }}
      />,
    );

    expect(screen.getByText("月別支出（円） 2015-01〜2026-10")).toBeInTheDocument();
    expect(screen.getAllByRole("row")).toHaveLength(2);
    const chart = screen.getByRole("img", { name: "予測と実績の推移" });
    expect(chart.querySelector("polyline[aria-label='当時の予測']")?.getAttribute("points")?.trim().split(/\s+/)).toHaveLength(12);
  });
  it("renders only the origin chart for the latest detail when the flag is off", () => {
    render(
      <ProductDetailPanel
        product={{ id: "household", name: "他の玩具", measure: "household_spending", unit: "yen" }}
        points={[]}
        timePointEnabled={false}
        outlook={{ forecastTotal: 1320, actualTotal: 1290, differenceRate: -2.3 }}
      />,
    );
    expect(screen.getByRole("heading", { name: "他の玩具" })).toHaveTextContent(/^他の玩具$/);
    const chart = screen.getByRole("img", { name: "予測と実績の推移" });
    expect(chart).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(chart.querySelector("line[x1='0'][y1='160'][x2='480'][y2='160']")).toBeInTheDocument();
    expect(chart.querySelector("line[aria-label='y-gridline']")).not.toBeInTheDocument();
  });

  it("omits the recent four-week sales line when the product has no recent sales value (demand forecast flag off)", () => {
    render(
      <ProductDetailPanel
        product={{ id: "P-004", name: "サンプル商品B", measure: "store_sales_amount", unit: "million_yen" }}
        points={[]}
      />,
    );

    expect(screen.queryByText(/直近4週販売数/)).toBeNull();
    expect(screen.queryByText(/直近4週販売数 0/)).toBeNull();
  });

  it("shows the recent four-week sales line with value 0 when the product's recent sales are 0", () => {
    render(
      <ProductDetailPanel
        product={{ id: "P-005", name: "サンプル商品C", measure: "store_sales_amount", unit: "million_yen", recent4WeeksSales: 0, previous4WeeksSales: 0 }}
        points={[]}
      />,
    );

    expect(screen.getByText(/直近4週販売数 0/)).toBeInTheDocument();
  });
});
