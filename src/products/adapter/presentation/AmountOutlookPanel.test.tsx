import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import {
  AmountOutlookPanel,
  formatDifferenceRate,
  formatOutlookValue,
  measureLabel,
  unitLabel,
  type AmountOutlookPanelProps,
} from "./AmountOutlookPanel";
import * as stories from "./AmountOutlookPanel.stories";
import {
  outlookFor,
  outlookPointsFor,
} from "../../../server/domain/amountOutlook";
import { ProductDetailPanel } from "./ProductDetailPanel";

describe("AmountOutlookPanel", () => {
  it.each([
    { measure: "household_spending" as const, expected: "支出" },
    { measure: "store_sales_amount" as const, expected: "販売額" },
    { measure: "sales_quantity" as const, expected: "販売数量" },
  ])("labels $measure as $expected", ({ measure, expected }) => {
    expect(measureLabel(measure)).toBe(expected);
  });

  it.each([
    { unit: "yen" as const, expected: "円" },
    { unit: "million_yen" as const, expected: "百万円" },
    { unit: "piece" as const, expected: "個" },
  ])("labels unit $unit as $expected", ({ unit, expected }) => {
    expect(unitLabel(unit)).toBe(expected);
  });

  it.each([
    { value: null, expected: "−" },
    { value: 20.66, expected: "+20.7" },
    { value: -38.9, expected: "-38.9" },
    { value: 0, expected: "+0.0" },
  ])("formats the difference $value as $expected", ({ value, expected }) => {
    expect(formatDifferenceRate(value)).toBe(expected);
  });

  it("shows a dash for a missing value", () => {
    expect(formatOutlookValue(null)).toBe("−");
    expect(formatOutlookValue(1720)).toBe("1,720");
  });

  it("keeps the origin detail output when the time-point feature is off", () => {
    const points = [
      { period: "2025-05", actual: 32, forecast: null, actualAfter: null },
      { period: "2025-06", actual: 30, forecast: null, actualAfter: null },
      { period: "2025-07", actual: null, forecast: 31, actualAfter: 31 },
      { period: "2025-08", actual: null, forecast: 31, actualAfter: 31 },
      { period: "2025-09", actual: null, forecast: 31, actualAfter: 31 },
    ];
    render(
      <ProductDetailPanel
        product={{ id: "household", name: "洗剤", measure: "household_spending", unit: "yen" }}
        points={points}
        outlook={{ lastPeriod: "2025-06", forecastPeriods: ["2025-07", "2025-08", "2025-09"], forecastTotal: 93, actualTotal: 93, differenceRate: 0 }}
        timePointEnabled={false}
      />,
    );

    expect(screen.getByRole("heading", { name: "洗剤" })).toHaveTextContent("洗剤");
    expect(screen.getByText("月別支出")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "予測と実績の推移" })).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    expect(screen.queryByText(/予測＝/)).not.toBeInTheDocument();
  });

  it("keeps the origin table markup and chart geometry when the time-point feature is off", () => {
    render(
      <AmountOutlookPanel
        measure="household_spending"
        unit="yen"
        asOf="2025-06-30"
        outlook={{
          method: "ses",
          lastPeriod: "2025-05",
          forecastPeriods: ["2025-07", "2025-08", "2025-09"],
          latestActual: 30,
          forecastPerMonth: 31,
          forecastTotal: 93,
          actualTotal: 93,
          differenceRate: 0,
        }}
        points={[
          { period: "2025-05", actual: 32, forecast: null, actualAfter: null },
          { period: "2025-06", actual: 30, forecast: null, actualAfter: null },
          { period: "2025-07", actual: null, forecast: 31, actualAfter: 31 },
        ]}
        timePointEnabled={false}
      />,
    );

    const table = screen.getByRole("table");
    expect(table.getAttribute("class")).toBe("w-full text-sm");
    expect(table.parentElement?.getAttribute("class")).toBe("space-y-3");
    expect(table.querySelector("th")?.getAttribute("class")).toBe("py-2");
    expect(table.querySelector("th:nth-child(2)")?.getAttribute("class")).toBe("py-2 text-right");
    expect(table.querySelector("td")?.getAttribute("class")).toBe("py-2");
    expect(table.querySelector("td:nth-child(2)")?.getAttribute("class")).toBe("py-2 text-right");

    const chart = screen.getByRole("img", { name: "予測と実績の推移" });
    expect(chart.querySelector("line[x1='0'][y1='160'][x2='480'][y2='160']")).toBeInTheDocument();
    expect(chart.querySelector("line[x1='0'][y1='20'][x2='0'][y2='160']")).toBeInTheDocument();
    expect(chart.querySelector("line[aria-label='時点']")?.getAttribute("x1")).toBe("0");
    expect(chart.querySelector("text[x='6'][y='16']")?.textContent).toBe("32");
    expect(chart.querySelector("text[x='0'][y='190']")?.textContent).toBe("2025-05");
    expect(chart.querySelector("text[x='480'][y='190']")?.textContent).toBe("2025-07");
    expect(chart.querySelector("line[aria-label='y-gridline']")).not.toBeInTheDocument();
  });

  it("keeps the complete origin panel markup when the time-point feature is off", () => {
    render(
      <AmountOutlookPanel
        measure="household_spending"
        unit="yen"
        asOf="2025-06-30"
        outlook={{
          method: "ses",
          lastPeriod: "2025-05",
          forecastPeriods: ["2025-07", "2025-08", "2025-09"],
          latestActual: 30,
          forecastPerMonth: 31,
          forecastTotal: 93,
          actualTotal: 93,
          differenceRate: 0,
        }}
        points={[
          { period: "2025-05", actual: 32, forecast: null, actualAfter: null },
          { period: "2025-06", actual: 30, forecast: null, actualAfter: null },
          { period: "2025-07", actual: null, forecast: 31, actualAfter: 31 },
        ]}
        timePointEnabled={false}
      />,
    );

    const panel = screen.getByRole("region", { name: "予測と実績" });
    const renderedElements = [panel, ...panel.querySelectorAll("*")].map((element) => ({
      tag: element.tagName.toLowerCase(),
      className: element.getAttribute("class"),
    }));
    expect(renderedElements).toEqual([
      { tag: "section", className: "space-y-3" },
      { tag: "h4", className: "font-semibold" },
      { tag: "div", className: "flex flex-wrap gap-3 text-xs" },
      { tag: "span", className: "inline-flex items-center gap-1" },
      { tag: "svg", className: "h-1 w-6" },
      { tag: "line", className: null },
      { tag: "span", className: null },
      { tag: "span", className: "inline-flex items-center gap-1" },
      { tag: "svg", className: "h-1 w-6" },
      { tag: "line", className: null },
      { tag: "span", className: null },
      { tag: "span", className: "inline-flex items-center gap-1" },
      { tag: "svg", className: "h-1 w-6" },
      { tag: "line", className: null },
      { tag: "span", className: null },
      { tag: "svg", className: "h-56 w-full" },
      { tag: "line", className: null },
      { tag: "line", className: null },
      { tag: "line", className: null },
      { tag: "polyline", className: null },
      { tag: "polyline", className: null },
      { tag: "polyline", className: null },
      { tag: "text", className: null },
      { tag: "text", className: null },
      { tag: "text", className: null },
      { tag: "text", className: null },
      { tag: "table", className: "w-full text-sm" },
      { tag: "thead", className: null },
      { tag: "tr", className: "border-b border-border text-left" },
      { tag: "th", className: "py-2" },
      { tag: "th", className: "py-2 text-right" },
      { tag: "th", className: "py-2 text-right" },
      { tag: "th", className: "py-2 text-right" },
      { tag: "tbody", className: null },
      { tag: "tr", className: null },
      { tag: "td", className: "py-2" },
      { tag: "td", className: "py-2 text-right" },
      { tag: "td", className: "py-2 text-right" },
      { tag: "td", className: "py-2 text-right" },
      { tag: "p", className: "text-xs text-muted-foreground" },
    ]);
  });

  it("shows the three-month forecast and actual with the difference", () => {
    const args = stories.HouseholdSpendingWithActuals
      .args as AmountOutlookPanelProps;
    render(<AmountOutlookPanel {...args} />);
    const table = screen.getByRole("table");
    const cells = within(table).getAllByRole("cell");
    expect(cells.map((cell) => cell.textContent)).toEqual([
      "2025-07〜09",
      formatOutlookValue(args.outlook.forecastTotal),
      formatOutlookValue(args.outlook.actualTotal),
      formatDifferenceRate(args.outlook.differenceRate),
    ]);
    expect(screen.getByRole("img", { name: "予測と実績の推移" })).toBeTruthy();
  });

  it("shows dashes for the actual and difference when no actual exists after the time point", () => {
    const args = stories.ActualsNotYetAvailable.args as AmountOutlookPanelProps;
    render(<AmountOutlookPanel {...args} />);
    const cells = within(screen.getByRole("table")).getAllByRole("cell");
    expect(cells).toHaveLength(4);
    expect(cells[2]?.textContent).toBe("−");
    expect(cells[3]?.textContent).toBe("−");
    expect(
      outlookFor([{ period: "2025-06", value: 1 }], "2025-06-30").actualTotal,
    ).toBeNull();
    expect(
      outlookPointsFor([{ period: "2025-06", value: 1 }], "2025-06-30").length,
    ).toBe(13);
  });

  it("renders the as-of marker, series legend, and distinct chart line styles", () => {
    const args = stories.HouseholdSpendingWithActuals
      .args as AmountOutlookPanelProps;
    render(<AmountOutlookPanel {...args} />);

    expect(screen.getByText("時点 2025-06")).toBeInTheDocument();
    for (const label of [
      "実績（時点まで）",
      "当時の予測",
      "実績（その後）",
    ]) {
      expect(screen.getByText(label)).toBeInTheDocument();
    }

    const chart = screen.getByRole("img", { name: "予測と実績の推移" });
    expect(chart.querySelector("line[aria-label='時点']")?.getAttribute("stroke-dasharray")).toBe("4 4");
    const series = [
      { label: "実績（時点まで）", dash: null, color: "#000000" },
      { label: "当時の予測", dash: "6 4", color: "#0070c0" },
      { label: "実績（その後）", dash: null, color: "#ed7d31" },
    ];
    for (const { label, dash, color } of series) {
      expect(
        chart.querySelector(`polyline[aria-label='${label}']`)?.getAttribute("stroke-dasharray"),
      ).toBe(dash);
      expect(chart.querySelector(`polyline[aria-label='${label}']`)?.getAttribute("stroke")).toBe(color);
    }
    expect(
      chart.querySelector("polyline[aria-label='当時の予測']")?.getAttribute("points")?.trim().split(/\s+/),
    ).toHaveLength(12);
    expect(
      chart.querySelector("polyline[aria-label='実績（時点まで）']")?.getAttribute("stroke"),
    ).not.toBe(
      chart.querySelector("polyline[aria-label='実績（その後）']")?.getAttribute("stroke"),
    );
  });

  it.each([
    "実績（時点まで）",
    "当時の予測",
    "実績（その後）",
  ])("renders a legend swatch matching the %s chart line", (label) => {
    const args = stories.HouseholdSpendingWithActuals
      .args as AmountOutlookPanelProps;
    render(<AmountOutlookPanel {...args} />);

    const chart = screen.getByRole("img", { name: "予測と実績の推移" });
    const line = chart.querySelector(`polyline[aria-label='${label}']`);
    const labelElement = screen.getByText(label);
    const legendEntry = labelElement.parentElement;
    const swatch = legendEntry?.querySelector(
      "svg line, [data-series-swatch], span[style]",
    );
    const readSwatchValue = (
      attribute: string,
      styleProperties: string[],
    ) => {
      for (const property of styleProperties) {
        const value =
          swatch?.getAttribute(attribute) ??
          swatch?.getAttribute(property) ??
          (swatch instanceof HTMLElement || swatch instanceof SVGElement
            ? swatch.style.getPropertyValue(property)
            : null);
        if (value) return value;
      }
      return null;
    };

    expect(swatch).not.toBeNull();
    expect(readSwatchValue("stroke", ["stroke", "color"])).toBe(
      line?.getAttribute("stroke"),
    );
    expect(readSwatchValue("stroke-dasharray", ["stroke-dasharray"])).toBe(
      line?.getAttribute("stroke-dasharray"),
    );
  });

  it("renders one three-month summary row with forecast, actual, and difference columns", () => {
    const args = stories.HouseholdSpendingWithActuals
      .args as AmountOutlookPanelProps;
    render(<AmountOutlookPanel {...args} />);

    const table = screen.getByRole("table");
    expect(within(table).getAllByRole("columnheader").map((header) => header.textContent)).toEqual([
      "期間",
      "予測（円）",
      "実績（円）",
      "差(%)",
    ]);
    expect(within(table).getAllByRole("row")).toHaveLength(2);
    expect(within(table).getAllByRole("row")[1]).toHaveTextContent("2025-07〜09");
  });

  it("renders the approved y-axis values and every-second-year x-axis labels", () => {
    const args = stories.HouseholdSpendingWithActuals.args as AmountOutlookPanelProps;
    const points = Array.from({ length: 142 }, (_, index) => {
      const year = 2015 + Math.floor(index / 12);
      const month = String((index % 12) + 1).padStart(2, "0");
      return {
        period: `${year}-${month}`,
        actual: index < 126 ? 100 : null,
        forecast: index >= 126 && index < 138 ? 100 : null,
        actualAfter: index >= 138 ? 100 : null,
      };
    });
    render(<AmountOutlookPanel {...args} points={points} />);

    const chart = screen.getByRole("img", { name: "予測と実績の推移" });
    for (const value of ["0", "50", "100"]) {
      expect(within(chart).getByText(value)).toBeInTheDocument();
    }
    for (const year of ["2015", "2017", "2019", "2021", "2023", "2025"]) {
      expect(within(chart).getByText(year)).toBeInTheDocument();
    }
  });

  it.each([
    { maximum: 32, tickLabels: ["0", "10", "20", "30"] },
    { maximum: 1316, tickLabels: ["0", "500", "1,000"] },
  ])("uses an adaptive y-axis for a maximum of $maximum", ({ maximum, tickLabels }) => {
    const args = stories.HouseholdSpendingWithActuals.args as AmountOutlookPanelProps;
    const points = [
      { period: "2025-05", actual: maximum, forecast: null, actualAfter: null },
      { period: "2025-06", actual: null, forecast: null, actualAfter: null },
    ];
    render(<AmountOutlookPanel {...args} points={points} />);

    const chart = screen.getByRole("img", { name: "予測と実績の推移" });
    for (const label of tickLabels) {
      expect(within(chart).getByText(label)).toBeInTheDocument();
    }
    const topTick = Number(tickLabels.at(-1)?.replace(",", ""));
    const expectedTopTickLabelY = 160 - (topTick / maximum) * 140 + 5;
    expect(
      within(chart).getByText(tickLabels.at(-1) as string).getAttribute("y"),
    ).toBe(String(expectedTopTickLabelY));
    const firstActualPoint = chart
      .querySelector("polyline[aria-label='実績（時点まで）']")
      ?.getAttribute("points")
      ?.split(/\s+/)[0]
      ?.split(",")
      .map(Number);
    expect(firstActualPoint?.[0]).toBeLessThanOrEqual(60);
    expect(firstActualPoint?.[1]).toBe(20);
  });

  it("keeps y-axis labels outside the plotted lines and draws a light gridline for every tick", () => {
    const args = stories.HouseholdSpendingWithActuals.args as AmountOutlookPanelProps;
    const points = [
      { period: "2025-05", actual: 32, forecast: null, actualAfter: null },
      { period: "2025-06", actual: null, forecast: null, actualAfter: null },
    ];
    render(<AmountOutlookPanel {...args} points={points} />);

    const chart = screen.getByRole("img", { name: "予測と実績の推移" });
    const tickLabels = ["0", "10", "20", "30"];
    const tickTexts = tickLabels.map((label) => within(chart).getByText(label));
    const tickX = tickTexts.map((text) => Number(text.getAttribute("x")));
    const lineX = Array.from(chart.querySelectorAll("polyline"))
      .flatMap((line) => (line.getAttribute("points") ?? "").split(/\s+/))
      .filter(Boolean)
      .map((point) => Number(point.split(",")[0]));
    expect(Math.max(...tickX)).toBeLessThan(Math.min(...lineX));

    const gridlines = Array.from(chart.querySelectorAll("line[aria-label='y-gridline']"));
    expect(gridlines).toHaveLength(tickLabels.length);
    expect(gridlines.every((line) => line.getAttribute("stroke") !== "var(--foreground)")).toBe(true);
  });

  it("starts the plot and every horizontal gridline near the chart left edge", () => {
    const args = stories.HouseholdSpendingWithActuals.args as AmountOutlookPanelProps;
    render(<AmountOutlookPanel {...args} />);

    const chart = screen.getByRole("img", { name: "予測と実績の推移" });
    const firstDataX = Number(
      chart
        .querySelector("polyline[aria-label='実績（時点まで）']")
        ?.getAttribute("points")
        ?.split(/\s+/)[0]
        ?.split(",")[0],
    );
    const gridlineX = Number(
      chart.querySelector("line[aria-label='y-gridline']")?.getAttribute("x1"),
    );

    expect(firstDataX).toBeLessThanOrEqual(60);
    expect(gridlineX).toBeLessThanOrEqual(60);
  });

  it("keeps the as-of label inside the chart and right-aligned before the marker", () => {
    const args = stories.HouseholdSpendingWithActuals.args as AmountOutlookPanelProps;
    render(<AmountOutlookPanel {...args} />);

    const chart = screen.getByRole("img", { name: "予測と実績の推移" });
    const label = within(chart).getByText("時点 2025-06");
    const marker = chart.querySelector("line[aria-label='時点']");
    expect(label.tagName.toLowerCase()).toBe("text");
    expect(label.getAttribute("text-anchor")).toBe("end");
    expect(Number(label.getAttribute("x"))).toBeGreaterThanOrEqual(0);
    expect(Number(label.getAttribute("x"))).toBeLessThan(500);
    expect(Number(label.getAttribute("y"))).toBeGreaterThanOrEqual(0);
    expect(Number(label.getAttribute("y"))).toBeLessThan(20);
    expect(Number(label.getAttribute("x"))).toBeLessThan(Number(marker?.getAttribute("x1")));
  });

  it("places the as-of label after the marker when the marker is at the left edge", () => {
    const args = stories.HouseholdSpendingWithActuals.args as AmountOutlookPanelProps;
    render(
      <AmountOutlookPanel
        {...args}
        outlook={{ ...args.outlook, lastPeriod: "2015-01" }}
        points={[
          { period: "2015-01", actual: 100, forecast: null, actualAfter: null },
          { period: "2015-02", actual: null, forecast: 100, actualAfter: null },
        ]}
      />,
    );

    const chart = screen.getByRole("img", { name: "予測と実績の推移" });
    const label = within(chart).getByText("時点 2015-01");
    const marker = chart.querySelector("line[aria-label='時点']");
    const markerX = Number(marker?.getAttribute("x1"));
    const labelX = Number(label.getAttribute("x"));

    expect(label.getAttribute("text-anchor")).toBe("start");
    expect(labelX).toBeGreaterThanOrEqual(markerX);
    expect(labelX).toBeGreaterThanOrEqual(0);
    expect(labelX).toBeLessThan(500);
  });
});
