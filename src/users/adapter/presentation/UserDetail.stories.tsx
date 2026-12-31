import type { Meta, StoryObj } from "@storybook/react-vite";
import { UserDetail } from "./UserDetail";
const meta = {
  title: "Users/UserDetail",
  component: UserDetail,
} satisfies Meta<typeof UserDetail>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {
  args: {
    user: {
      id: "user",
      displayName: "利用者",
      roleId: "owner",
      orgUnitIds: [],
      disabled: false,
    },
    roles: [],
    orgUnits: [],
    onSave: async () => undefined,
    onDisable: async () => undefined,
  },
};
export const SuperAdmin: Story = {
  args: {
    user: {
      id: "admin.sample",
      displayName: "管理者",
      roleId: "super-admin",
      orgUnitIds: [],
      disabled: false,
    },
    roles: [],
    orgUnits: [],
    onSave: async () => undefined,
    onDisable: async () => undefined,
  },
};
