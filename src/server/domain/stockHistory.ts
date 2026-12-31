import type { Stock } from "./types";

export type StockDay = { storeId: string; productId: string; date: string; onHand: number };
export type StockoutDay = { storeId: string; productId: string; date: string };
export type StockCount = { storeId: string; productId: string; countedOn: string; bookQuantity: number; countedQuantity: number; difference: number };

export const stockoutRateOf = (input: { soldPairs: readonly { storeId: string; productId: string }[]; latestStocks: readonly Stock[]; history: readonly StockDay[] }): number | null => {
  const historyByPair = new Map<string, StockDay[]>();
  for (const row of input.history) {
    const key = `${row.storeId}\u0000${row.productId}`;
    const rows = historyByPair.get(key);
    if (rows) rows.push(row);
    else historyByPair.set(key, [row]);
  }
  const latestStockByPair = new Map(input.latestStocks.map((stock) => [`${stock.storeId}\u0000${stock.productId}`, stock]));
  const rates = input.soldPairs.flatMap((pair) => {
    const key = `${pair.storeId}\u0000${pair.productId}`;
    const history = historyByPair.get(key) ?? [];
    const latest = latestStockByPair.get(key);
    if (!history.length && !latest) return [];
    return [history.length ? history.filter((row) => row.onHand <= 0).length / history.length : latest!.onHand <= 0 ? 1 : 0];
  });
  return rates.length ? rates.reduce((sum, rate) => sum + rate, 0) / rates.length : null;
};
