import type { Meta, StoryObj } from "@storybook/react-vite";
import { TenantSelector } from "./TenantSelector";
const meta = {
  title: "Tenant/TenantSelector",
  component: TenantSelector,
} satisfies Meta<typeof TenantSelector>;
export default meta;
export const Default: StoryObj<typeof meta> = {
  args: {
    tenants: [{ id: "tenant-a", name: "SAMPLE" }],
    selectedTenantId: "tenant-a",
    onSelect: () => {},
  },
};
