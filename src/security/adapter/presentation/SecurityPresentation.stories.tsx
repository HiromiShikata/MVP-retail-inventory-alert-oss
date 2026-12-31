import type { Meta, StoryObj } from "@storybook/react-vite";
import { SecurityPresentation } from "./SecurityPresentation";
const meta = {
  title: "Security/SecurityPresentation",
  component: SecurityPresentation,
} satisfies Meta<typeof SecurityPresentation>;
export default meta;
export const Disabled: StoryObj<typeof meta> = {
  args: {
    required: false,
    loaded: true,
    submitting: false,
    error: null,
    onChange: () => undefined,
  },
};
export const Enabled: StoryObj<typeof meta> = {
  args: {
    required: true,
    loaded: true,
    submitting: false,
    error: null,
    onChange: () => undefined,
  },
};
export const Error: StoryObj<typeof meta> = {
  args: {
    required: false,
    loaded: true,
    submitting: false,
    error: "保存できません",
    onChange: () => undefined,
  },
};
