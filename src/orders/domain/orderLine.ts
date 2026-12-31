import type { Product } from "../../domain/entities";
import { requiredOrderQuantity } from "../../domain/inventory";

import type { Order } from "../../domain/entities";

export const orderTotal = (order: Order): number => (order.lines ?? []).reduce((total, line) => total + line.quantity * line.unitPrice, 0);

export const lineQuantity = (product: Product): number => requiredOrderQuantity(product.targetStock ?? product.stock, product.stock, product.inTransit ?? 0, product.onOrder ?? 0);
export const lineSubtotal = (product: Product): number => product.price * lineQuantity(product);
