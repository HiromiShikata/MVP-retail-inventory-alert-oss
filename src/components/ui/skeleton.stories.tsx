import type { Meta, StoryObj } from "@storybook/react";
import { Skeleton } from "./skeleton";

const meta = { title: "UI/Skeleton", component: Skeleton } satisfies Meta<typeof Skeleton>;
export default meta;
export const Default: StoryObj<typeof meta> = { args: { className: "h-4 w-32" } };
