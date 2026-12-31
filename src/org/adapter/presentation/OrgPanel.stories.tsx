import type { Meta, StoryObj } from "@storybook/react-vite";
import { OrgPanel } from "./OrgPanel";
const meta = { title: "Org/OrgPanel", component: OrgPanel } satisfies Meta<
  typeof OrgPanel
>;
export default meta;
export const Default: StoryObj<typeof meta> = {
  args: {
    units: [
      { id: "root", name: "本部", kind: "会社", parentId: null, tenantId: "A" },
    ],
    users: [],
    stores: [],
    onCreate: async () => {},
    onRename: async () => {},
    onMove: async () => {},
    onDelete: async () => {},
  },
};

export const UnlinkedStores: StoryObj<typeof meta> = {
  args: {
    ...Default.args,
    stores: [
      { id: "S-007", name: "サンプル店舗G", code: "S-007", orgUnitId: null },
    ],
  },
};

export const UnlinkedStoresWithoutUnit: StoryObj<typeof meta> = {
  args: {
    ...UnlinkedStores.args,
    units: [],
  },
};
