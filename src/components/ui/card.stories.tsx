import type { Meta, StoryObj } from "@storybook/react";
import { Card } from "./card";

const meta = { title: "UI/Card", component: Card } satisfies Meta<typeof Card>;
export default meta;
export const Default: StoryObj<typeof meta> = { args: { children: "カードの内容" } };
