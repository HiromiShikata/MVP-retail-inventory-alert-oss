import type { Meta, StoryObj } from "@storybook/react";
import { Badge } from "./badge";

const meta = { title: "UI/Badge", component: Badge } satisfies Meta<typeof Badge>;
export default meta;
export const Default: StoryObj<typeof meta> = { args: { children: "欠品の恐れ", variant: "warning" } };
