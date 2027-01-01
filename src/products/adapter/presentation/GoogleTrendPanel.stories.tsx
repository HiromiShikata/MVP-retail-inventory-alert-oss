import type { Meta, StoryObj } from "@storybook/react";
import { GoogleTrendPanel } from "./GoogleTrendPanel";

const meta = { title: "商品/Googleトレンド", component: GoogleTrendPanel } satisfies Meta<typeof GoogleTrendPanel>;
export default meta;
export const Default: StoryObj<typeof meta> = { args: { trend: { state: "ok", term: "サンプル商品A", fetchedAt: "2026-12-24T10:20:30Z", weeks: Array.from({ length: 52 }, (_, index) => ({ weekStart: `2026-01-${String((index % 28) + 1).padStart(2, "0")}`, value: 38 + (index % 9) })) } } };
