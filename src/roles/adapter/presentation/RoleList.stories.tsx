import type { Meta, StoryObj } from "@storybook/react-vite";
import { RoleList } from "./RoleList";
const meta = { title: "Roles/RoleList", component: RoleList } satisfies Meta<
  typeof RoleList
>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {
  args: { roles: [], onCreate: () => undefined, onSelect: () => undefined },
};
