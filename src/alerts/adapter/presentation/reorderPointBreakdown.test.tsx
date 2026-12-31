import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ReorderPointBreakdown } from "./ReorderPointBreakdown";

const breakdown = {
  onHand: 3,
  inTransit: 0,
  onOrder: 2,
  effectiveStock: 5,
  dailyDemand: 1.2,
  reviewPeriodDays: 7,
  leadTimeDays: 7,
  leadTimeSource: "default" as const,
  serviceLevel: 0.95,
  safetyStock: 8.3,
  reorderPoint: 25.3,
  targetStock: 33.8,
  orderQuantity: 29,
};

describe("ReorderPointBreakdown", () => {
  it("renders each approved formula line", () => {
    render(<ReorderPointBreakdown breakdown={breakdown} />);
    const lines = [
      "有効在庫: 5 個（手持 3 ＋ 輸送中 0 ＋ 発注残 2）",
      "予測日販: 1.2 個（月ごとの販売数 ÷ 在庫がある日数の指数平滑）",
      "リードタイム: 7 日（実績なしのため既定）",
      "安全在庫: 8.3 個（欠品しない割合 95%、z × √((発注間隔 ＋ リードタイム) × 日販標準偏差² ＋ 日販² × リードタイム標準偏差²)）",
      "発注点: 25.3 個（予測日販 × (発注間隔 7 日 ＋ リードタイム 7 日) ＋ 安全在庫）",
      "目標在庫: 33.8 個（発注点 ＋ 予測日販 × 発注間隔）",
      "発注量: 29 個（目標在庫 − 有効在庫、切り上げ）",
    ];
    for (const line of lines) {
      expect(
        screen.getByText((_, element) => element?.textContent === line),
      ).toBeVisible();
    }
  });

  it("renders each formula label in muted colour", () => {
    render(<ReorderPointBreakdown breakdown={breakdown} />);
    for (const { label, line } of [
      {
        label: "有効在庫:",
        line: "有効在庫: 5 個（手持 3 ＋ 輸送中 0 ＋ 発注残 2）",
      },
      {
        label: "予測日販:",
        line: "予測日販: 1.2 個（月ごとの販売数 ÷ 在庫がある日数の指数平滑）",
      },
      {
        label: "リードタイム:",
        line: "リードタイム: 7 日（実績なしのため既定）",
      },
      {
        label: "安全在庫:",
        line: "安全在庫: 8.3 個（欠品しない割合 95%、z × √((発注間隔 ＋ リードタイム) × 日販標準偏差² ＋ 日販² × リードタイム標準偏差²)）",
      },
      {
        label: "発注点:",
        line: "発注点: 25.3 個（予測日販 × (発注間隔 7 日 ＋ リードタイム 7 日) ＋ 安全在庫）",
      },
      { label: "目標在庫:", line: "目標在庫: 33.8 個（発注点 ＋ 予測日販 × 発注間隔）" },
      {
        label: "発注量:",
        line: "発注量: 29 個（目標在庫 − 有効在庫、切り上げ）",
      },
    ]) {
      const lineElement = screen.getByText(
        (_, element) => element?.textContent === line,
      );
      expect(within(lineElement).getByText(label)).toHaveClass(
        "text-muted-foreground",
      );
    }
  });
});
