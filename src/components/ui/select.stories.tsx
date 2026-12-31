import type { Meta, StoryObj } from "@storybook/react";
import { Select } from "./select";

const meta = { title: "UI/Select", component: Select } satisfies Meta<typeof Select>;
export default meta;
export const Default: StoryObj<typeof meta> = { args: { children: <option value="store-a">サンプル店舗A</option>, defaultValue: "store-a", "aria-label": "店舗" } };
