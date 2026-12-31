import type { Meta, StoryObj } from "@storybook/react-vite";
import { RoleDetail } from "./RoleDetail";
const meta = {
  title: "Roles/RoleDetail",
  component: RoleDetail,
} satisfies Meta<typeof RoleDetail>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {
  args: {
    role: { id: "role", name: "ロール", kind: "custom", permissions: [] },
    onSave: async () => undefined,
    onDelete: async () => undefined,
  },
};
