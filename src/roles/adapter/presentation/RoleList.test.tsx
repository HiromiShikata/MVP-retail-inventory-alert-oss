import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { RoleList } from "./RoleList";

describe("RoleList", () => {
  it("shows bundle labels, fixed markers, counts including disabled users, and detail links", () => {
    render(<RoleList roles={[{ id: "owner", name: "Owner", kind: "owner", permissions: ["user-management"], userCount: 2 }]} onCreate={vi.fn()} onSelect={vi.fn()} />);
    expect(screen.getByText("固定")).toBeVisible(); expect(screen.getByText("利用者の管理")).toBeVisible(); expect(screen.getByText("2")).toBeVisible();
    expect(screen.getByRole("link", { name: "Owner" })).toHaveAttribute("href", "#/roles/owner");
    expect(screen.getByRole("link", { name: "ロールを作成" })).toHaveAttribute("href", "#/roles/new");
  });

  it("does not show the audit-log bundle unless the feature is available", () => {
    const role = { id: "custom", name: "監査担当", kind: "custom" as const, permissions: ["audit-log-viewing" as const], userCount: 0 };
    const renderRoleList = (auditLogAvailable: boolean) => render(<RoleList {...({ roles: [role], onCreate: vi.fn(), onSelect: vi.fn(), auditLogAvailable } as Parameters<typeof RoleList>[0])} />);
    const { rerender } = renderRoleList(false);
    expect(screen.queryByText("監査ログの閲覧")).not.toBeInTheDocument();
    rerender(<RoleList {...({ roles: [role], onCreate: vi.fn(), onSelect: vi.fn(), auditLogAvailable: true } as Parameters<typeof RoleList>[0])} />);
    expect(screen.getByText("監査ログの閲覧")).toBeInTheDocument();
  });
});
