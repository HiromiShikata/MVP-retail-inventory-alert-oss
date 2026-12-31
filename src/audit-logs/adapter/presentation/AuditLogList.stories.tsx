import type { Meta, StoryObj } from "@storybook/react";
import { AuditLogList } from "./AuditLogList";
const meta = { title: "画面/監査ログ/監査ログ一覧", component: AuditLogList } satisfies Meta<typeof AuditLogList>;
export default meta;
const items = [{ id: "log-2026-1208-001", kind: "user", target: "staff-042", at: "2026-12-20T12:30:00.000Z", actorUserId: "owner-001", actorName: "山田 花子", before: null, after: { disabled: true } }];
export const Default: StoryObj<typeof AuditLogList> = { args: { items, total: 1, actors: [{ userId: "owner-001", name: "山田 花子" }], kinds: ["login", "user"], filters: {}, limit: 50, offset: 0, onFiltersChange: () => undefined, loading: false, error: null } };
