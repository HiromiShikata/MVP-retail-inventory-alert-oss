import type { Meta, StoryObj } from "@storybook/react";
import { Button } from "./button";

const meta = { title: "UI/Button", component: Button } satisfies Meta<typeof Button>;
export default meta;
export const Default: StoryObj<typeof meta> = { args: { children: "保存" } };
