import type { InventoryAlert, Order, Product } from "../../domain/entities";
import { requiredOrderQuantity } from "../../domain/inventory";

export const LARGE_ORDER_AMOUNT_YEN: number = 100000;

const wholeOrderQuantity = (quantity: number): number => Math.ceil(Math.round(quantity * 1e6) / 1e6);

export const isOrderableAlert = (alert: InventoryAlert): boolean => alert.kind === "shortage-risk" || alert.kind === "reorder-point-breach";

export const createOrderFromAlerts = (alerts: readonly InventoryAlert[], products: readonly Product[], orderId: string): Order | null => {
  const selected = alerts.filter(isOrderableAlert);
  const lines = selected.flatMap((alert) => {
    const product = products.find((item) => item.id === alert.productId);
    if (!product) return [];
    return [{ productId: product.id, quantity: wholeOrderQuantity(requiredOrderQuantity(product.targetStock ?? product.stock, product.stock, product.inTransit ?? 0, product.onOrder ?? 0)), unitPrice: product.price }];
  });
  if (!lines.length) return null;
  const amount = lines.reduce((total, line) => total + (products.find((product) => product.id === line.productId)?.price ?? 0) * line.quantity, 0);
  const status = selected.some((alert) => alert.kind === "shortage-risk") || amount > LARGE_ORDER_AMOUNT_YEN ? "承認待ち" : "提案";
  return { id: orderId, storeId: selected[0].storeId, status, supplier: "仕入先未確定", createdAt: new Date().toISOString().slice(0, 10), lines };
};
