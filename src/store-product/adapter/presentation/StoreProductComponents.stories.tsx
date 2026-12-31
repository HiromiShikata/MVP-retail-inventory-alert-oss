import type { Meta, StoryObj } from "@storybook/react-vite";
import { ProductInfoCards } from "./ProductInfoCards";
import { StoreProductMetrics } from "./StoreProductMetrics";
import { LeadTimeCard } from "./LeadTimeCard";
import { StockJudgementBar } from "./StockJudgementBar";
import { AgeBucketBar } from "./AgeBucketBar";
import { ReceiptLotTable } from "./ReceiptLotTable";
import { storeProductStockFixture } from "./fixtures";

const meta = {
  title: "StoreProduct/Components",
  parameters: { layout: "padded" },
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;
export const ProductInfoCardsStory: Story = {
  render: () => <ProductInfoCards data={storeProductStockFixture} />,
};
export const StoreProductMetricsStory: Story = {
  render: () => <StoreProductMetrics stock={storeProductStockFixture.stock} />,
};
export const LeadTimeCardStory: Story = {
  render: () => <LeadTimeCard stock={storeProductStockFixture.stock} />,
};
export const StockJudgementBarStory: Story = {
  render: () => <StockJudgementBar stock={storeProductStockFixture.stock} />,
};
export const AgeBucketBarStory: Story = {
  render: () => <AgeBucketBar stock={storeProductStockFixture.stock} />,
};
export const ReceiptLotTableStory: Story = {
  render: () => <ReceiptLotTable stock={storeProductStockFixture.stock} />,
};
