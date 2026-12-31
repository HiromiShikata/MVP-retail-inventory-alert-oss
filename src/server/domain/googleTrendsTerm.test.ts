import { describe, expect, it } from "vitest";
import { googleTrendsSearchTermOf } from "./googleTrendsTerm";

describe("googleTrendsSearchTermOf", () => {
  it.each([
    { netTrendTerm: "商品固有語", expected: "商品固有語" },
    { netTrendTerm: "  商品固有語  ", expected: "  商品固有語  " },
    { netTrendTerm: "", expected: null },
    { netTrendTerm: "   ", expected: null },
    { netTrendTerm: null, expected: null },
    { netTrendTerm: undefined, expected: null },
  ])("resolves $netTrendTerm to $expected without a category fallback", ({ netTrendTerm, expected }) => {
    expect(googleTrendsSearchTermOf({ netTrendTerm })).toBe(expected);
  });
});
