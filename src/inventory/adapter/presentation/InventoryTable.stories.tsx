import type { Meta, StoryObj } from "@storybook/react";
import { InventoryTable } from "./InventoryTable";

const meta = {
  title: "画面/在庫/在庫表",
  component: InventoryTable,
} satisfies Meta<typeof InventoryTable>;
export default meta;

export const Default: StoryObj<typeof meta> = {
  args: {
    rows: [
      {
        storeId: "S-001",
        storeName: "サンプル店舗A",
        productId: "P-001",
        productName: "サンプル商品A",
        onHand: 1,
        onOrder: 0,
        effectiveStock: 1,
        unitCost: null,
        stockValueAmount: null,
        stockDays: 2.575978208501196,
      },
    ],
  },
};
