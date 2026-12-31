import type { Meta, StoryObj } from "@storybook/react";
import { Tabs } from "./tabs";

const meta = { title: "UI/Tabs", component: Tabs } satisfies Meta<typeof Tabs>;
export default meta;
export const Default: StoryObj<typeof meta> = { args: { children: "タブの内容" } };
