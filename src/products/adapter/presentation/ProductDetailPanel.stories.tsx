import type { Meta, StoryObj } from "@storybook/react";
import { outlookFor, outlookPointsFor, type PeriodValue } from "../../../server/domain/amountOutlook";
import { ProductDetailPanel } from "./ProductDetailPanel";

const rows: PeriodValue[] = [
  { period: "2025-01", value: 406 },
  { period: "2025-02", value: 311 },
  { period: "2025-03", value: 425 },
  { period: "2025-04", value: 397 },
  { period: "2025-05", value: 502 },
  { period: "2025-06", value: 436 },
  { period: "2025-07", value: 548 },
  { period: "2025-08", value: 755 },
  { period: "2025-09", value: 417 },
];
const asOf = "2025-06-30";
const household = {
  id: "household",
  name: "洗剤",
  measure: "household_spending" as const,
  unit: "yen" as const,
  condition: "新品",
  stock: 24,
};
const commercial = {
  ...household,
  id: "commercial",
  name: "飲料",
  measure: "store_sales_amount" as const,
  unit: "million_yen" as const,
};
const argsFor = (product: typeof household | typeof commercial) => ({
  product,
  asOf,
  outlook: outlookFor(rows, asOf),
  points: outlookPointsFor(rows, asOf),
  timePointEnabled: true,
});

const meta = {
  title: "画面/商品/ProductDetailPanel",
  component: ProductDetailPanel,
} satisfies Meta<typeof ProductDetailPanel>;
export default meta;

export const Household: StoryObj<typeof ProductDetailPanel> = { args: argsFor(household) };
export const Commercial: StoryObj<typeof ProductDetailPanel> = { args: argsFor(commercial) };
