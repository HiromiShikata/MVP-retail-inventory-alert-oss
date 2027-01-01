import type { Meta, StoryObj } from "@storybook/react";
import { DemandForecastPanel } from "./DemandForecastPanel";

const meta = { title: "商品/需要予測", component: DemandForecastPanel } satisfies Meta<typeof DemandForecastPanel>;
export default meta;
export const Default: StoryObj<typeof meta> = { args: { forecast: { annualDaily: 8.0499, regularDaily: 7.5, correction: { state: "ok", factor: 1.536 }, correctedDaily: 11.234 } } };
