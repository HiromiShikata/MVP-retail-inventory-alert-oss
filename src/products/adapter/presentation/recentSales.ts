import type { Product } from "../../../server/domain/types";

export const formatRecentDifference = (product: Pick<Product, "recent4WeeksSales" | "previous4WeeksSales">) => {
  const difference = (product.recent4WeeksSales ?? 0) - (product.previous4WeeksSales ?? 0);
  return difference > 0 ? `+${difference}` : `${difference}`;
};
