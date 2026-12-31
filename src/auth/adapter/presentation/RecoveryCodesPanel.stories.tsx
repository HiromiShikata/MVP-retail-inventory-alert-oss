import type { Meta, StoryObj } from "@storybook/react-vite";
import { RecoveryCodesPanel } from "./RecoveryCodesPanel";
const meta = {
  title: "Auth/RecoveryCodesPanel",
  component: RecoveryCodesPanel,
} satisfies Meta<typeof RecoveryCodesPanel>;
export default meta;
export const Default: StoryObj<typeof meta> = {
  args: { codes: ["a2k4-m7p9", "b3n5-q8r2"], onDone: () => undefined },
};
