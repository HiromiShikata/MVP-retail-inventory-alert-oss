import { describe, expect, it } from "vitest";
import { googleTrendsSearchTermOf } from "./googleTrendsTerm";

describe("googleTrendsSearchTermOf", () => {
  const categoryTerms = [
    { category: "book", searchTerm: "漫画" },
    { category: "hobby", searchTerm: "鉄道模型" },
  ];

  it.each([
    { netTrendTerm: "商品固有語", category: "book", expected: "商品固有語" },
    { netTrendTerm: "  商品固有語  ", category: "book", expected: "  商品固有語  " },
    { netTrendTerm: "", category: "book", expected: "漫画" },
    { netTrendTerm: "   ", category: "book", expected: "漫画" },
    { netTrendTerm: null, category: "hobby", expected: "鉄道模型" },
    { netTrendTerm: null, category: "unknown", expected: null },
  ])("resolves $netTrendTerm and $category to $expected", ({ netTrendTerm, category, expected }) => {
    expect(googleTrendsSearchTermOf({ netTrendTerm, category }, categoryTerms)).toBe(expected);
  });
});
