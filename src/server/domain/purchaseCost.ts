export type PurchaseCost = { productId: string; unitCost: number; arrivedOn: string };

export const isNewerArrival = (candidate: PurchaseCost, current: PurchaseCost | undefined): boolean =>
  current === undefined || candidate.arrivedOn >= current.arrivedOn;

export const latestPurchaseCosts = (candidates: readonly PurchaseCost[]): PurchaseCost[] => {
  const byProduct = new Map<string, PurchaseCost>();
  for (const candidate of candidates)
    if (isNewerArrival(candidate, byProduct.get(candidate.productId))) byProduct.set(candidate.productId, candidate);
  return [...byProduct.values()];
};
