import type { Meta,StoryObj } from "@storybook/react";
import { Page } from "./page";
const meta={title:"レイアウト/Page",component:Page} satisfies Meta<typeof Page>;
export default meta;
export const Default:StoryObj<typeof meta>={args:{title:"商品",children:"内容"}};
