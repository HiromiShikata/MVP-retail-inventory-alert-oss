import { describe, expect, it } from "vitest";
import { departmentLabel } from "./entities";

describe("departmentLabel", () => {
  it("does not label an unknown condition as new or used", () => {
    const cases = [
      ["trading-card", null, "トレカ"],
      ["game", null, "ゲーム"],
      ["trading-card", "new", "トレカ（新品）"],
      ["trading-card", "used", "トレカ（中古）"],
      ["game", "new", "ゲーム（新品）"],
      ["game", "used", "ゲーム（中古）"],
      ["trading-card", undefined, "トレカ（新品）"],
      ["game", undefined, "ゲーム（新品）"],
      ["unclassified" as never, null, "未分類"],
    ] as const;

    for (const [department, condition, expected] of cases) {
      expect(departmentLabel(department, condition)).toBe(expected);
    }
  });
});
