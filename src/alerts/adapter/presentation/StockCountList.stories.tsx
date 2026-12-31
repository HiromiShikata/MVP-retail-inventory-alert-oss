import type { Meta, StoryObj } from "@storybook/react";
import { StockCountList } from "./StockCountList";
const meta = { title: "画面/アラート/棚卸差異", component: StockCountList } satisfies Meta<typeof StockCountList>;
export default meta;
export const Default: StoryObj<typeof meta> = { args: { stockCounts: [{ storeId: "S-1", productId: "P-1", countedOn: "2026-12-25", bookQuantity: 3, countedQuantity: 2, difference: -1 }] } };
