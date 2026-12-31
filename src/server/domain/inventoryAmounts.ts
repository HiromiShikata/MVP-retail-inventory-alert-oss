export const effectiveStockOf = (onHand: number, onOrder: number): number => onHand + onOrder;

export const recommendedOrderQuantity = (targetStock: number, effectiveStock: number): number =>
  Math.ceil(Math.max(0, targetStock - effectiveStock));

export const amountOf = (quantity: number, unitCost: number | null): number | null =>
  unitCost === null ? null : quantity * unitCost;

export const profitAmountOf = (quantity: number, price: number, unitCost: number | null): number | null =>
  unitCost === null ? null : quantity * (price - unitCost);

export const crossRatioOf = (price: number, unitCost: number | null, annualSales: number, stock: number): number | null => {
  if (unitCost === null || price === 0 || stock === 0) return null;
  const grossMarginRate = (price - unitCost) / price;
  return (grossMarginRate * annualSales) / stock;
};
