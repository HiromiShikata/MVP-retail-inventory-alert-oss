import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const { apiMock } = vi.hoisted(() => ({
  apiMock: {
    me: vi.fn(), stores: vi.fn().mockResolvedValue([]), overview: vi.fn().mockResolvedValue({ qualifies: true, nodes: [] }),
    roles: vi.fn(), createRole: vi.fn(), updateRole: vi.fn(), deleteRole: vi.fn(),
    alerts: vi.fn().mockResolvedValue([]), products: vi.fn().mockResolvedValue([]), orders: vi.fn().mockResolvedValue([]), vouchers: vi.fn().mockResolvedValue([]), alertSummary: vi.fn().mockResolvedValue({ sellThroughRate: null, crossRatio: null }),
  },
}));
vi.mock("../api/client", () => ({ api: apiMock }));
import { App } from "../App";
import Roles from "./index";

const fixed = { id: "owner", name: "Owner", kind: "owner" as const, permissions: ["user-management"], userCount: 2 };
const custom = { id: "custom-role", name: "店舗担当", kind: "custom" as const, permissions: ["ordering"], userCount: 3 };
const setup = (hash = "#/roles", permissions = ["role-management"], auditLogAvailable = false) => {
  apiMock.me.mockResolvedValue({ userId: "owner-user", displayName: "Owner", roleId: "owner", permissions, auditLogAvailable, tenantId: "A", tenantName: "SAMPLE" });
  apiMock.roles.mockResolvedValue([fixed, auditLogAvailable ? { ...custom, permissions: ["ordering", "audit-log-viewing"] } : custom]); location.hash = hash; render(<App />);
};
afterEach(() => { location.hash = "#/alerts"; vi.clearAllMocks(); });

describe("roles page", () => {
  it("lists bundle labels, user counts, and fixed markers", async () => {
    setup(); expect(await screen.findByRole("columnheader", { name: "ロール" })).toBeVisible(); const table = screen.getByRole("table"); expect(within(table).getByText("利用者の管理")).toBeVisible(); expect(within(table).getByText("発注")).toBeVisible(); expect(within(table).getByText("3")).toBeVisible(); expect(within(table).getByText("固定")).toBeVisible();
  });

  it("creates a role with checked bundles from the new-role route", async () => {
    apiMock.createRole.mockResolvedValue({ ...custom, id: "new-role", name: "新しいロール" }); setup("#/roles/new");
    fireEvent.change(await screen.findByLabelText("ロール名"), { target: { value: "新しいロール" } }); fireEvent.click(screen.getByRole("checkbox", { name: "発注" })); fireEvent.click(screen.getByRole("button", { name: "保存" }));
    await waitFor(() => expect(apiMock.createRole).toHaveBeenCalledWith({ name: "新しいロール", permissions: ["ordering"] }));
  });

  it("does not show a delete button for a new role", async () => {
    setup("#/roles/new");
    await screen.findByLabelText("ロール名");
    expect(screen.queryByRole("button", { name: "削除" })).toBeNull();
  });

  it("updates and deletes a custom role after confirming", async () => {
    apiMock.updateRole.mockResolvedValue({ ...custom, name: "更新ロール" }); apiMock.deleteRole.mockResolvedValue(undefined); vi.spyOn(window, "confirm").mockReturnValue(true); setup("#/roles/custom-role");
    fireEvent.change(await screen.findByLabelText("ロール名"), { target: { value: "更新ロール" } }); fireEvent.click(screen.getByRole("checkbox", { name: "売価の変更" })); fireEvent.click(screen.getByRole("button", { name: "保存" }));
    await waitFor(() => expect(apiMock.updateRole).toHaveBeenCalledWith("custom-role", { name: "更新ロール", permissions: ["ordering", "price-change"] })); location.hash = "#/roles/custom-role"; window.dispatchEvent(new HashChangeEvent("hashchange")); fireEvent.click(await screen.findByRole("button", { name: "削除" })); fireEvent.click(await screen.findByRole("button", { name: "削除する" })); await waitFor(() => expect(apiMock.deleteRole).toHaveBeenCalledWith("custom-role"));
  });

  it("shows a server conflict with role alert", async () => {
    apiMock.updateRole.mockRejectedValue(new Error("同じ名前のロールがあります")); setup("#/roles/custom-role"); fireEvent.click(await screen.findByRole("button", { name: "保存" })); await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("同じ名前のロールがあります"));
  });

  it("locks fixed roles and exposes no write controls", async () => {
    setup("#/roles/owner"); expect(await screen.findByLabelText("ロール名")).toBeDisabled(); expect(screen.queryByRole("button", { name: "保存" })).toBeNull(); expect(screen.queryByRole("button", { name: "削除" })).toBeNull();
  });

  it("passes audit-log availability to the role screen", async () => {
    apiMock.me.mockResolvedValue({ userId: "owner-user", displayName: "Owner", permissions: ["role-management"], auditLogAvailable: true });
    apiMock.roles.mockResolvedValue([{ ...custom, permissions: ["ordering", "audit-log-viewing"] }]);
    render(<Roles />);
    expect(await screen.findByText(/監査ログの閲覧/)).toBeVisible();
  });
});
