import type { Meta, StoryObj } from "@storybook/react";
import { LoadingPlaceholder } from "./loading-placeholder";

const meta = {
  title: "UI/LoadingPlaceholder",
  component: LoadingPlaceholder,
} satisfies Meta<typeof LoadingPlaceholder>;
export default meta;
export const Default: StoryObj<typeof meta> = {};
