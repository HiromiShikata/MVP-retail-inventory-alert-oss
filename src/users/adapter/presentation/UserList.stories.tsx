import type { Meta, StoryObj } from "@storybook/react-vite";
import { UserList } from "./UserList";

const meta = { title: "Users/UserList", component: UserList } satisfies Meta<
  typeof UserList
>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {
  args: {
    users: [],
    roles: [],
    orgUnits: [],
    onInvite: () => undefined,
    onSelect: () => undefined,
  },
};
export const SuperAdmin: Story = {
  args: {
    users: [{
      id: "admin.sample",
      displayName: "管理者",
      roleId: "super-admin",
      orgUnitIds: [],
      disabled: false,
    }],
    roles: [],
    orgUnits: [],
    onInvite: () => undefined,
    onSelect: () => undefined,
  },
};
