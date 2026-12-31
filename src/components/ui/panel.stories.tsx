import type { Meta,StoryObj } from "@storybook/react";
import { Panel } from "./panel";
const meta={title:"レイアウト/Panel",component:Panel} satisfies Meta<typeof Panel>;
export default meta;
export const Default:StoryObj<typeof meta>={args:{children:"内容"}};
