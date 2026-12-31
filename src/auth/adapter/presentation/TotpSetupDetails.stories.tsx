import type { Meta, StoryObj } from "@storybook/react-vite";
import { TotpSetupDetails } from "./TotpSetupDetails";
const meta = {
  title: "Auth/TotpSetupDetails",
  component: TotpSetupDetails,
} satisfies Meta<typeof TotpSetupDetails>;
export default meta;
export const Default: StoryObj<typeof meta> = {
  args: {
    secret: "JBSWY3DPEHPK3PXP",
    otpauthUri: "otpauth://totp/在庫アラート:staff?secret=JBSWY3DPEHPK3PXP",
  },
};
