import type { Meta, StoryObj } from "@storybook/react-vite";
import { AccountPresentation } from "./AccountPresentation";
const meta = {
  title: "Account/AccountPresentation",
  component: AccountPresentation,
} satisfies Meta<typeof AccountPresentation>;
export default meta;
const base = {
  setup: null,
  codes: null,
  password: "",
  code: "",
  error: null,
  submitting: false,
  onPassword: () => undefined,
  onCode: () => undefined,
  onBegin: () => undefined,
  onEnable: () => undefined,
  onRegenerate: () => undefined,
  onDisable: () => undefined,
  onDone: () => undefined,
};
export const Unenrolled: StoryObj<typeof meta> = {
  args: {
    ...base,
    status: {
      enabled: false,
      recoveryCodesRemaining: 0,
      tenantRequired: false,
    },
  },
};
export const Setup: StoryObj<typeof meta> = {
  args: {
    ...base,
    status: {
      enabled: false,
      recoveryCodesRemaining: 0,
      tenantRequired: false,
    },
    setup: { secret: "JBSWY3DPEHPK3PXP", otpauthUri: "otpauth://totp/example" },
  },
};
export const Enrolled: StoryObj<typeof meta> = {
  args: {
    ...base,
    status: { enabled: true, recoveryCodesRemaining: 7, tenantRequired: false },
  },
};
export const Error: StoryObj<typeof meta> = {
  args: {
    ...base,
    status: {
      enabled: false,
      recoveryCodesRemaining: 0,
      tenantRequired: false,
    },
    error: "パスワードが正しくありません",
  },
};
