import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { DemandForecastPanel } from "./DemandForecastPanel";

const trend = { state: "noTerm" as const };

describe("DemandForecastPanel", () => {
  it("renders the four forecast rows and formats values", () => {
    render(<DemandForecastPanel trend={trend} forecast={{ annualDaily: 8.0499, regularDaily: 7.5, correction: { state: "ok", factor: 1.536 }, correctedDaily: 11.234 }} />);
    expect(screen.getByText("需要予測")).toBeInTheDocument();
    expect(screen.getByText("直近1年 日販")).toBeInTheDocument();
    expect(screen.getByText("セール週除く")).toBeInTheDocument();
    expect(screen.getByText("トレンド補正")).toBeInTheDocument();
    expect(screen.getByText("補正後 日販")).toBeInTheDocument();
    expect(screen.getByText("8.05")).toBeInTheDocument();
    expect(screen.getByText("7.50")).toBeInTheDocument();
    expect(screen.getByText("1.54")).toBeInTheDocument();
    expect(screen.getByText("11.23")).toBeInTheDocument();
  });

  it("says sale weeks are not excluded when sales have no price", () => {
    render(<DemandForecastPanel trend={trend} forecast={{ annualDaily: 8.14, regularDaily: null, saleWeeksUnpriced: true, correction: { state: "ok", factor: 0.87 }, correctedDaily: 7.08 }} />);
    expect(screen.getByText("売価がないため外していない")).toBeInTheDocument();
    expect(screen.getByText("7.08")).toBeInTheDocument();
  });

  it("uses the specified unavailable values", () => {
    render(<DemandForecastPanel trend={trend} forecast={{ annualDaily: null, regularDaily: null, correction: { state: "noData" }, correctedDaily: null }} />);
    expect(screen.getAllByText("未算出")).toHaveLength(2);
    expect(screen.getByText("取得前")).toBeInTheDocument();
    expect(screen.getByText("—")).toBeInTheDocument();
  });
});
