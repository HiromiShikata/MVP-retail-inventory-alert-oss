import { describe, expect, it } from "vitest";
import { isReturnable } from "./returnPolicy";

describe("return policy", () => {
  it("allows a consignment item through its deadline", () => {
    expect(isReturnable("新刊委託", "2026-12-17", "2026-12-17")).toBe(true);
    expect(isReturnable("新刊委託", "2026-12-18", "2026-12-17")).toBe(true);
  });

  it.each(["注文", "買切", "中古買取"] as const)("does not allow %s items regardless of deadline", (tradeTerm) => {
    expect(isReturnable(tradeTerm, "2099-01-01", "2026-12-17")).toBe(false);
  });

  it("returns false directly for non-returnable trade terms", () => {
    expect(isReturnable("買切", null, "2026-12-17")).toBe(false);
  });
});
