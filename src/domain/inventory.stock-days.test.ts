import { describe, expect, it } from "vitest";
import { stockDays } from "./inventory";

describe("stock days", () => {
  it("returns the uncapped value when stock exceeds 180 days", () => {
    expect(stockDays(200, 1)).toBe(200);
  });
});
