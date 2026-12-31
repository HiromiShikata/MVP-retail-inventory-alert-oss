import type { Meta, StoryObj } from "@storybook/react-vite";
import type { StoreProductStockView } from "../../../domain/storeProductStock";
import StoreProductPresentation from ".";
import { storeProductStockFixture } from "./fixtures";

const meta = {
  title: "StoreProduct/Presentation",
  component: StoreProductPresentation,
} satisfies Meta<typeof StoreProductPresentation>;
export default meta;
type Story = StoryObj<typeof meta>;
const fullData: StoreProductStockView = {
  ...storeProductStockFixture,
  storeId: "S-1",
  productId: "P-002",
};
export const FullData: Story = {
  args: {
    data: fullData,
    storeId: fullData.storeId,
    productId: fullData.productId,
  },
};
export const NoReceipts: Story = {
  args: {
    data: {
      ...fullData,
      stock: {
        ...fullData.stock,
        ageBuckets: [
          { bucket: "0-30", quantity: 0 },
          { bucket: "31-60", quantity: 0 },
          { bucket: "61-90", quantity: 0 },
          { bucket: "91-180", quantity: 0 },
          { bucket: "181-", quantity: 0 },
          { bucket: "unknown", quantity: 34 },
        ],
        receiptLots: [],
        unknownRemainingQuantity: 34,
      },
    },
    storeId: fullData.storeId,
    productId: fullData.productId,
  },
};
export const NoSales: Story = {
  args: {
    data: {
      ...fullData,
      stock: {
        ...fullData.stock,
        soldLast28Days: 0,
        averageDailySales28: 0,
        stockDays: null,
        judgement: { kind: "noSales" },
      },
    },
    storeId: fullData.storeId,
    productId: fullData.productId,
  },
};
export const NoLeadTimeSample: Story = {
  args: {
    data: {
      ...fullData,
      stock: {
        ...fullData.stock,
        leadTime: {
          sampleCount: 0,
          minDays: null,
          medianDays: null,
          maxDays: null,
        },
        judgement: { kind: "noLeadTimeSample" },
      },
    },
    storeId: fullData.storeId,
    productId: fullData.productId,
  },
};
export const Loading: Story = { args: { storeId: "S-1", productId: "P-002" } };
