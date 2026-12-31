import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { GoogleTrendPanel } from "./GoogleTrendPanel";

const weeks = Array.from({ length: 52 }, (_, index) => ({
  weekStart: `2026-${String((index % 12) + 1).padStart(2, "0")}-01`,
  value: index + 1,
}));

describe("GoogleTrendPanel", () => {
  it.each([
    [{ state: "noTerm" as const }, "検索語が未登録です"],
    [{ state: "noData" as const, term: "サンプル商品A" }, "Google トレンドのデータが不足しています"],
  ])("shows the %s state without a chart", (trend, message) => {
    render(<GoogleTrendPanel trend={trend} />);
    expect(screen.getByText(message)).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: "Google トレンド 週次" })).not.toBeInTheDocument();
    if ("term" in trend) expect(screen.getByText(trend.term)).toBeInTheDocument();
  });

  it("shows an empty chart frame for a registered term that has not been fetched", () => {
    render(<GoogleTrendPanel trend={{ state: "notFetched", term: "サンプル商品A" }} />);
    const chart = screen.getByRole("img", { name: "Google トレンド 週次" });
    expect(screen.getByText("サンプル商品A")).toBeInTheDocument();
    expect(chart.textContent).toContain("Google トレンドの値は取得前");
    expect(Array.from(chart.querySelectorAll("text")).map((label) => label.textContent)).toEqual(["100", "0"]);
    expect(chart.querySelector("polyline")).not.toBeInTheDocument();
    expect(chart.querySelectorAll("circle")).toHaveLength(0);
  });

  it("renders the registered term, 52 trend points and fetched date", () => {
    render(<GoogleTrendPanel trend={{ state: "ok", term: "サンプル商品A", fetchedAt: "2026-12-24T10:20:30Z", weeks }} />);
    const chart = screen.getByRole("img", { name: "Google トレンド 週次" });
    expect(screen.getByText("サンプル商品A")).toBeInTheDocument();
    expect(screen.getByText((_, element) => element?.textContent === "出典: Google トレンド　取得日 2026-12-24")).toBeInTheDocument();
    expect(chart.querySelector("polyline")?.getAttribute("points")?.trim().split(/\s+/)).toHaveLength(52);
  });
});
