import type { Meta, StoryObj } from "@storybook/react";
import { Separator } from "./separator";

const meta = { title: "UI/Separator", component: Separator } satisfies Meta<typeof Separator>;
export default meta;
export const Default: StoryObj<typeof meta> = { args: {} };
