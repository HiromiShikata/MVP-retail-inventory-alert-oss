import type { Meta, StoryObj } from "@storybook/react-vite";
import { UserInviteDialog } from "./UserInviteDialog";

const meta = { title: "Users/UserInviteDialog", component: UserInviteDialog } satisfies Meta<typeof UserInviteDialog>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: {
    open: true,
    id: "",
    displayName: "",
    roleId: "staff",
    roleOptions: [{ id: "staff", name: "現場担当者" }],
    orgUnits: [],
    orgUnitIds: [],
    result: null,
    error: null,
    onChangeId: () => undefined,
    onChangeDisplayName: () => undefined,
    onChangeRoleId: () => undefined,
    onToggleGroup: () => undefined,
    onSubmit: () => undefined,
    onCopy: () => undefined,
    onClose: () => undefined,
  },
};
