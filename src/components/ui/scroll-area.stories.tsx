import type { Meta, StoryObj } from "@storybook/react";
import { ScrollArea } from "./scroll-area";

const meta = { title: "UI/ScrollArea", component: ScrollArea } satisfies Meta<typeof ScrollArea>;
export default meta;
export const Default: StoryObj<typeof meta> = { args: { children: "スクロール可能な領域" } };
