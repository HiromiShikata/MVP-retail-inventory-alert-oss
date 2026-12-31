import type { Meta, StoryObj } from "@storybook/react";
import { ReorderPointBreakdown } from "./ReorderPointBreakdown";
const meta = { title: "画面/アラート/発注点の内訳", component: ReorderPointBreakdown } satisfies Meta<typeof ReorderPointBreakdown>;
export default meta;
export const Default: StoryObj<typeof meta> = { args: { breakdown: { onHand: 3, inTransit: 0, onOrder: 2, effectiveStock: 5, dailyDemand: 1.2, reviewPeriodDays: 7, leadTimeDays: 7, leadTimeSource: "default", serviceLevel: 0.95, safetyStock: 8.3, reorderPoint: 25.3, targetStock: 33.8, orderQuantity: 29 } } };
