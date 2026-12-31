import type { Meta, StoryObj } from "@storybook/react-vite";
import { UserAffiliationGroups } from "./UserAffiliationGroups";

const meta = { title: "Users/UserAffiliationGroups", component: UserAffiliationGroups } satisfies Meta<typeof UserAffiliationGroups>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: {
    orgUnits: [
      { id: "company", name: "SAMPLE", kind: "会社", parentId: null, tenantId: "T-SAMPLE" },
      { id: "store", name: "テスト店舗", kind: "店舗", parentId: "company", tenantId: "T-SAMPLE" },
      { id: "book", name: "book", kind: "部署", parentId: "store", tenantId: "T-SAMPLE" },
      { id: "magazine", name: "magazine", kind: "部署", parentId: "store", tenantId: "T-SAMPLE" },
    ],
    selectedIds: [],
    onToggle: () => undefined,
  },
};
