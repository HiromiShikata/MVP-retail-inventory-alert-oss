import type { Meta, StoryObj } from "@storybook/react";
import { Input } from "./input";

const meta = { title: "UI/Input", component: Input } satisfies Meta<typeof Input>;
export default meta;
export const Default: StoryObj<typeof meta> = { args: { placeholder: "商品名" } };
