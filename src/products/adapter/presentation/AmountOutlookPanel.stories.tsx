import type { Meta, StoryObj } from "@storybook/react";
import {
  outlookFor,
  outlookPointsFor,
  type PeriodValue,
} from "../../../server/domain/amountOutlook";
import { AmountOutlookPanel } from "./AmountOutlookPanel";

const toyValues = [
  406, 311, 425, 397, 502, 436, 548, 755, 417, 395, 569, 1053, 478, 358, 573,
  366, 510, 399, 540, 672, 471, 406,
];
const toyRows: PeriodValue[] = toyValues.map((value, index) => ({
  period: `${2025 + Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, "0")}`,
  value,
}));
const commercialValues = [
  106889, 107689, 114792, 106120, 119454, 112324, 99042, 108132,
];
const commercialRows: PeriodValue[] = commercialValues.map((value, index) => ({
  period: `2026-${String(index + 3).padStart(2, "0")}`,
  value,
}));

const panel = (
  measure: "household_spending" | "store_sales_amount",
  unit: "yen" | "million_yen",
  asOf: string,
  rows: PeriodValue[],
) => ({
  measure,
  unit,
  asOf,
  outlook: outlookFor(rows, asOf),
  points: outlookPointsFor(rows, asOf),
});

const meta = {
  title: "画面/商品/AmountOutlookPanel",
  component: AmountOutlookPanel,
} satisfies Meta<typeof AmountOutlookPanel>;
export default meta;

export const HouseholdSpendingWithActuals: StoryObj<typeof AmountOutlookPanel> =
  { args: panel("household_spending", "yen", "2025-06-30", toyRows) };
export const StoreSalesAmountWithActuals: StoryObj<typeof AmountOutlookPanel> =
  {
    args: panel(
      "store_sales_amount",
      "million_yen",
      "2026-07-31",
      commercialRows,
    ),
  };
export const ActualsNotYetAvailable: StoryObj<typeof AmountOutlookPanel> = {
  args: panel("household_spending", "yen", "2026-10-31", toyRows),
};
