import type { Meta, StoryObj } from "@storybook/react";
import { TimePointSelect } from "./TimePointSelect";

const choices = ["2025-05-31", "2025-06-30", "2025-07-31"];

const meta = {
  title: "画面/共通/TimePointSelect",
  component: TimePointSelect,
} satisfies Meta<typeof TimePointSelect>;
export default meta;

export const Default: StoryObj<typeof TimePointSelect> = {
  args: { value: "", choices, onChange: () => undefined },
};

export const Latest: StoryObj<typeof TimePointSelect> = {
  args: { value: "", choices, onChange: () => undefined },
};

export const ChosenMonth: StoryObj<typeof TimePointSelect> = {
  args: { value: "2025-06-30", choices, onChange: () => undefined },
};
