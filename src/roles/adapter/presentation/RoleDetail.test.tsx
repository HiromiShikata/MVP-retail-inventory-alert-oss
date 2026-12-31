import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { RoleDetail } from "./RoleDetail";

describe("RoleDetail", () => {
  it("locks fixed roles and exposes edit/delete only for custom roles", () => {
    const onSave = vi.fn();
    const { rerender } = render(<RoleDetail role={{ id: "owner", name: "Owner", kind: "owner", permissions: ["user-management"] }} onSave={onSave} onDelete={vi.fn()} />);
    expect(screen.getByLabelText("ロール名")).toBeDisabled(); expect(screen.queryByRole("button", { name: "保存" })).toBeNull(); expect(screen.queryByRole("button", { name: "削除" })).toBeNull();
    rerender(<RoleDetail role={{ id: "custom", name: "店舗担当", kind: "custom", permissions: [] }} onSave={onSave} onDelete={vi.fn()} />);
    expect(screen.getByLabelText("ロール名")).not.toBeDisabled(); expect(screen.getByRole("button", { name: "保存" })).toBeVisible(); expect(screen.getByRole("button", { name: "削除" })).toBeVisible();
    fireEvent.click(screen.getByRole("link", { name: "ロール一覧へ戻る" })); expect(location.hash).toBe("#/roles");
  });

  it("hides the audit-log permission bundle unless the feature is available", () => {
    const role = { id: "custom", name: "店舗担当", kind: "custom" as const, permissions: ["audit-log-viewing" as const] };
    const renderRoleDetail = (auditLogAvailable: boolean) => render(<RoleDetail {...({ role, onSave: vi.fn(), onDelete: vi.fn(), auditLogAvailable } as Parameters<typeof RoleDetail>[0])} />);
    const { rerender } = renderRoleDetail(false);
    expect(screen.queryByLabelText("監査ログの閲覧")).not.toBeInTheDocument();
    rerender(<RoleDetail {...({ role, onSave: vi.fn(), onDelete: vi.fn(), auditLogAvailable: true } as Parameters<typeof RoleDetail>[0])} />);
    expect(screen.getByLabelText("監査ログの閲覧")).toBeInTheDocument();
  });
});
