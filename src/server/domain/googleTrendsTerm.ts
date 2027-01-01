export type GoogleTrendCategoryTerm = { category: string; searchTerm: string };

export const googleTrendsSearchTermOf = (product: { netTrendTerm?: string | null; category: string }, categoryTerms: readonly GoogleTrendCategoryTerm[]): string | null => {
  if (product.netTrendTerm !== null && product.netTrendTerm !== undefined && product.netTrendTerm.trim() !== "") return product.netTrendTerm;
  return categoryTerms.find((term) => term.category === product.category)?.searchTerm ?? null;
};
