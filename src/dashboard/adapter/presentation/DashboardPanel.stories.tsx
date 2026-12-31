import type { Meta, StoryObj } from "@storybook/react";
import { DashboardPanel } from "./DashboardPanel";
import type { DashboardView } from "../../../api/client";

const sampleDashboard = {
  summary: {
    stock: { productCount: 0, amount: 0 },
    toPurchase: { count: 20, amount: 0, withoutCostCount: 20 },
    stagnant: { count: 8, amount: 0 },
    shortageRisk: { count: 5, profitAmount: 0 },
    productsWithoutCostCount: 10,
  },
  toPurchase: [
    {
      id: "00000000-0000-4000-8000-000000000002",
      kind: "shortage-risk",
      productId: "P-001",
      storeId: "S-001",
      status: "未対応",
      createdAt: "2026-12-20T00:00:00.000Z",
      productName: "サンプル商品A",
      storeName: "サンプル店舗A",
      stockDays: 2.5,
      quantity: 0,
      price: 1200,
      unitCost: null,
      purchaseAmount: null,
      profitAmount: null,
      stockValueAmount: null,
    },
  ],
  stagnant: [],
} as unknown as DashboardView;

const meta = {
  title: "画面/ダッシュボード",
  component: DashboardPanel,
  args: { onCreateOrder: () => undefined },
} satisfies Meta<typeof DashboardPanel>;
export default meta;

export const Default: StoryObj<typeof meta> = {
  args: { data: sampleDashboard },
};

export const CreatingOrder: StoryObj<typeof meta> = {
  args: {
    data: sampleDashboard,
    creatingOrderAlertIds: new Set([sampleDashboard.toPurchase[0].id]),
  },
};
