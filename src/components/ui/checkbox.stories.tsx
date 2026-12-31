import type { Meta, StoryObj } from "@storybook/react";
import { Checkbox } from "./checkbox";

const meta = { title: "UI/Checkbox", component: Checkbox } satisfies Meta<typeof Checkbox>;
export default meta;
export const Default: StoryObj<typeof meta> = { args: { "aria-label": "選択肢" } };
