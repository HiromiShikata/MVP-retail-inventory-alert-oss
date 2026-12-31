import type { Meta, StoryObj } from "@storybook/react";
import { OutlookTable, type OutlookTableRow } from "./OutlookTable";

const household: OutlookTableRow = {
  id: "household",
  name: "洗剤",
  measure: "household_spending",
  unit: "yen",
  forecastPeriod: "2025-07〜2025-09",
  actualPeriod: "2025-10〜2025-12",
  forecast: 123,
  actual: 148.461,
  asOfActual: 123,
};
const commercial: OutlookTableRow = {
  id: "commercial",
  name: "飲料",
  measure: "store_sales_amount",
  unit: "million_yen",
  forecastPeriod: "2025-07〜2025-09",
  actualPeriod: "2025-10〜2025-12",
  forecast: 100,
  actual: null,
  asOfActual: 100,
};

const meta = {
  title: "画面/商品/OutlookTable",
  component: OutlookTable,
} satisfies Meta<typeof OutlookTable>;
export default meta;

export const Household: StoryObj<typeof OutlookTable> = {
  args: { rows: [household], onSelect: () => undefined, asOf: "2025-06-30" },
};
export const Commercial: StoryObj<typeof OutlookTable> = {
  args: { rows: [commercial], onSelect: () => undefined, asOf: "2025-06-30" },
};
