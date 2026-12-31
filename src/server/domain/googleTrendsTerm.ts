export const googleTrendsSearchTermOf = (product: { netTrendTerm?: string | null }): string | null =>
  product.netTrendTerm !== null && product.netTrendTerm !== undefined && product.netTrendTerm.trim() !== "" ? product.netTrendTerm : null;
