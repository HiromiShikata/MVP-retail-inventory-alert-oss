import type { Meta, StoryObj } from "@storybook/react";
import { Switch } from "./switch";

const meta = { title: "UI/Switch", component: Switch } satisfies Meta<
  typeof Switch
>;
export default meta;
export const On: StoryObj<typeof meta> = {
  args: { checked: true, "aria-label": "通知" },
};
export const Off: StoryObj<typeof meta> = {
  args: { checked: false, "aria-label": "通知" },
};
export const Disabled: StoryObj<typeof meta> = {
  args: { checked: false, disabled: true, "aria-label": "通知" },
};
