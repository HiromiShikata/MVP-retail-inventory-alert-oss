import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AmountOutlookPanel } from "./AmountOutlookPanel";
import type { AmountOutlook, AmountOutlookPoint } from "../../../server/domain/amountOutlook";

const outlook: AmountOutlook = {
  method: "ses",
  lastPeriod: "2026-01",
  forecastPeriods: ["2026-02", "2026-03", "2026-04"],
  latestActual: 200,
  forecastPerMonth: 210,
  forecastTotal: 630,
  actualTotal: null,
  differenceRate: null,
};

const points: AmountOutlookPoint[] = [
  { period: "2015-01", actual: 100, forecast: null, actualAfter: null },
  { period: "2026-01", actual: 200, forecast: null, actualAfter: null },
  { period: "2026-10", actual: null, forecast: null, actualAfter: null },
];

describe("AmountOutlookPanel with a time point", () => {
  it("titles the chart with the period span of all points, not only the periods with actuals", () => {
    render(
      <AmountOutlookPanel
        measure="household_spending"
        unit="yen"
        asOf="2026-01-31"
        outlook={outlook}
        points={points}
      />,
    );

    expect(screen.getByText("月別支出（円） 2015-01〜2026-10")).toBeInTheDocument();
  });

  it("draws the chart at the full width of its card, not at a fixed height that leaves it half as wide", () => {
    render(
      <AmountOutlookPanel
        measure="household_spending"
        unit="yen"
        asOf="2026-01-31"
        outlook={outlook}
        points={points}
      />,
    );

    const chart = screen.getByRole("img", { name: "予測と実績の推移" });
    expect(chart.getAttribute("class")).toContain("w-full");
    expect(chart.getAttribute("class")).toContain("h-auto");
    expect(chart.getAttribute("class")).not.toContain("h-56");
  });
});
