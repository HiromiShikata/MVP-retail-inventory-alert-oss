import type { Meta, StoryObj } from "@storybook/react";
import { Dialog } from "./dialog";

const meta = { title: "UI/Dialog", component: Dialog } satisfies Meta<typeof Dialog>;
export default meta;
export const Default: StoryObj<typeof meta> = { args: { children: "ダイアログの内容" } };
