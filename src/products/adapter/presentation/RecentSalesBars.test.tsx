import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { RecentSalesBars } from "./RecentSalesBars";

describe("RecentSalesBars", () => {
  it("draws a baseline and labels the newest bar as recent below it", () => {
    render(<RecentSalesBars recentWeeklySales={[10, 12, 9, 11]} />);
    const chart = screen.getByRole("img", { name: "直近4週販売数 週次" });
    const baseline = chart.querySelector("line[aria-label='baseline']");
    const newestBar = chart.querySelector("rect:last-of-type");
    const recentLabel = Array.from(chart.querySelectorAll("text")).find((text) => text.textContent === "直近");

    expect(baseline).toBeInTheDocument();
    expect(newestBar).toBeInTheDocument();
    expect(recentLabel).toBeInTheDocument();
    expect(Number(recentLabel?.getAttribute("y"))).toBeGreaterThan(
      Number(newestBar?.getAttribute("y")) + Number(newestBar?.getAttribute("height")),
    );
  });
});
