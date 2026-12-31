import type { Meta, StoryObj } from "@storybook/react-vite";
import { TwoFactorVerifyForm } from "./TwoFactorVerifyForm";
const meta = {
  title: "Auth/TwoFactorVerifyForm",
  component: TwoFactorVerifyForm,
} satisfies Meta<typeof TwoFactorVerifyForm>;
export default meta;
export const Default: StoryObj<typeof meta> = {
  args: {
    onSubmit: () => undefined,
    onCancel: () => undefined,
    errorMessage: null,
    submitting: false,
  },
};
