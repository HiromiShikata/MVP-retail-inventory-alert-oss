import type { Meta, StoryObj } from "@storybook/react";
import { Alert } from "./alert";

const meta = { title: "UI/Alert", component: Alert } satisfies Meta<typeof Alert>;
export default meta;
export const Default: StoryObj<typeof meta> = { args: { children: "在庫が少なくなっています" } };
