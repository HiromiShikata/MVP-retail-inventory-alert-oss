import type { Meta, StoryObj } from "@storybook/react";
import { Table } from "./table";

const meta = { title: "UI/Table", component: Table } satisfies Meta<typeof Table>;
export default meta;
export const Default: StoryObj<typeof meta> = { args: { children: "テーブルの内容" } };
