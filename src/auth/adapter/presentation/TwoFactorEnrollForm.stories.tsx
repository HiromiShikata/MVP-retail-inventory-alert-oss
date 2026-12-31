import type { Meta, StoryObj } from "@storybook/react-vite";
import { TwoFactorEnrollForm } from "./TwoFactorEnrollForm";
const meta = {
  title: "Auth/TwoFactorEnrollForm",
  component: TwoFactorEnrollForm,
} satisfies Meta<typeof TwoFactorEnrollForm>;
export default meta;
export const Default: StoryObj<typeof meta> = {
  args: {
    secret: "JBSWY3DPEHPK3PXP",
    otpauthUri: "otpauth://totp/在庫アラート:staff?secret=JBSWY3DPEHPK3PXP",
    onSubmit: () => undefined,
    onCancel: () => undefined,
    errorMessage: null,
    submitting: false,
  },
};
