import type { Meta, StoryObj } from "@storybook/react";
import { Empty } from "./screen";

const meta = { title: "UI/Screen", component: Empty } satisfies Meta<typeof Empty>;
export default meta;
export const EmptyState: StoryObj<typeof meta> = { args: {} };
