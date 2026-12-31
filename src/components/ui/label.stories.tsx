import type { Meta, StoryObj } from "@storybook/react";
import { Label } from "./label";

const meta = { title: "UI/Label", component: Label } satisfies Meta<typeof Label>;
export default meta;
export const Default: StoryObj<typeof meta> = { args: { children: "商品名", htmlFor: "product" } };
