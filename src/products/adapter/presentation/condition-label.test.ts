import { describe, expect, it } from "vitest";
import { conditionLabel } from "./index";

describe("conditionLabel", () => {
  it("renders an unknown condition as an empty label", () => {
    const cases = [
      [null, ""],
      ["new", "新品"],
      ["used", "中古"],
    ] as const;

    for (const [condition, expected] of cases) {
      expect(conditionLabel(condition)).toBe(expected);
    }
  });
});
