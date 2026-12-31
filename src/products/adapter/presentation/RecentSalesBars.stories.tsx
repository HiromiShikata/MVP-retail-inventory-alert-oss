import type { Meta, StoryObj } from "@storybook/react";
import { RecentSalesBars } from "./RecentSalesBars";

const meta = { title: "商品/直近4週販売数", component: RecentSalesBars } satisfies Meta<typeof RecentSalesBars>;
export default meta;
export const Default: StoryObj<typeof meta> = { args: { recentWeeklySales: [32, 35, 30, 32, 35, 30, 32, 35, 30, 32, 35, 30] } };
