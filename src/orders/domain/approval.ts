import type { Order } from "../../domain/entities";
import { LARGE_ORDER_AMOUNT_YEN } from "./orderActions";
export type OrderApprovalInput = { amountYen: number; isNewRelease: boolean; shortageRisk: boolean };
export const orderApprovalStatus = (order: Order, input: OrderApprovalInput): Order["status"] => order.status === "提案" && input.amountYen <= LARGE_ORDER_AMOUNT_YEN && !input.isNewRelease && !input.shortageRisk ? "発注済み" : order.status === "提案" ? "承認待ち" : order.status;
export const orderStatusIcon = (status: Order["status"]): string => ({ 提案: "Lightbulb", 承認待ち: "Schedule", 発注済み: "ShoppingCart", 入荷済み: "CheckCircle" })[status];
