import type { InventoryAlert } from "../../domain/entities";
import type { Product, ReturnRecord, TransferProposal } from "../../domain/entities";

export const markAlertsDone = (alerts: readonly InventoryAlert[], ids: readonly string[]): InventoryAlert[] => alerts.map((alert) => ids.includes(alert.id) ? { ...alert, status: "対応済み" } : alert);
export const markAlertsInProgress = (alerts: readonly InventoryAlert[], ids: readonly string[]): InventoryAlert[] => alerts.map((alert) => ids.includes(alert.id) ? { ...alert, status: "対応中" } : alert);
export const createReturnRecord = (alert: InventoryAlert, product: Product, id: string): ReturnRecord | null => product.tradeTerm === "委託" ? { id, alertId: alert.id, productId: product.id, storeId: alert.storeId } : null;
export const validateProductPrice = (price: number): number | null => Number.isInteger(price) && price > 0 ? price : null;
export const changeProductPrice = (products: Product[], productId: string, price: number): Product[] => validateProductPrice(price) === null ? products : products.map((product) => product.id === productId ? { ...product, price } : product);
export const createTransferProposal = (alert: InventoryAlert, toStoreId: string, quantity: number, id: string): TransferProposal => ({ id, alertId: alert.id, productId: alert.productId, fromStoreId: alert.storeId, toStoreId, quantity });
