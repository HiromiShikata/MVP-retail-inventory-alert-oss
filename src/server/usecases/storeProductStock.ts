import {
  buildStoreProductStock,
  type StoreProductStockView,
} from "../../domain/storeProductStock";
import type { Deps } from "./ports";
import { stockAsOf } from "../domain/stockMovements";
export type { StoreProductStockView } from "../../domain/storeProductStock";
const addDays = (value: string, count: number) =>
  new Date(Date.parse(`${value}T00:00:00Z`) + count * 86400000)
    .toISOString()
    .slice(0, 10);
export const getStoreProductStock = async (
  deps: Deps,
  input: { storeId: string; productId: string; asOf: string; atTimePoint?: boolean },
): Promise<StoreProductStockView | null> => {
  const [store, product, currentStocks, movements, sales, receipts] = await Promise.all([
    deps.stores.get(input.storeId),
    deps.products.get(input.productId),
    deps.stock.list(input.storeId, input.productId),
    input.atTimePoint
      ? deps.stockMovements?.list(input.storeId, input.productId, input.asOf) ?? Promise.resolve([])
      : Promise.resolve([]),
    deps.sales.list(input.storeId, input.productId),
    deps.purchaseReceipts.list(input.storeId, input.productId),
  ]);
  const stocks = input.atTimePoint
    ? stockAsOf(movements, input.asOf)
    : currentStocks;
  if (!store || !product || !stocks[0]) return null;
  const start = addDays(input.asOf, -27);
  const soldLast28Days = sales
    .filter((sale) => sale.soldOn >= start && sale.soldOn <= input.asOf)
    .reduce((sum, sale) => sum + sale.quantity, 0);
  return {
    asOf: input.asOf,
    storeId: store.id,
    storeName: store.name,
    productId: product.id,
    productName: product.name,
    productJan: product.jan,
    department: product.department,
    condition:
      product.condition === "used"
        ? "used"
        : product.condition === "new"
          ? "new"
          : null,
    stock: buildStoreProductStock({
      asOf: input.asOf,
      onHand: stocks[0].onHand,
      inTransit: stocks[0].inTransit,
      onOrder: stocks[0].onOrder,
      soldLast28Days,
      receipts: input.atTimePoint
        ? receipts.filter((receipt) => receipt.receivedOn <= input.asOf)
        : receipts,
    }),
  };
};
