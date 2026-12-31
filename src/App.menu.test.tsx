import { render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const apiMock = vi.hoisted(() => ({
  me: vi.fn().mockResolvedValue({
    userId: "user-1",
    displayName: "利用者",
    permissions: ["organization-management", "user-management", "role-management", "data-import"],
    roleId: "tenant-admin",
    tenantId: "tenant-1",
    tenantName: "SAMPLE",
  }),
  stores: vi.fn().mockResolvedValue([]),
}));

vi.mock("./api/client", () => ({ api: apiMock }));
vi.mock("./dashboard", () => ({ default: () => <div>dashboard-screen</div> }));
vi.mock("./alerts", () => ({ default: () => <div>alerts-screen</div> }));
vi.mock("./inventory", () => ({ default: () => <div>inventory-screen</div> }));
vi.mock("./products", () => ({ default: () => <div>products-screen</div> }));
vi.mock("./stores", () => ({ default: () => <div>stores-screen</div> }));
vi.mock("./orders", () => ({ default: () => <div>orders-screen</div> }));
vi.mock("./vouchers", () => ({ default: () => <div>vouchers-screen</div> }));
vi.mock("./import", () => ({ default: () => <div>import-screen</div> }));
vi.mock("./org", () => ({ default: () => <div>org-screen</div> }));
vi.mock("./users", () => ({ default: () => <div>users-screen</div> }));
vi.mock("./audit-logs", () => ({ default: () => <div>audit-logs-screen</div> }));

import { App } from "./App";

const primaryLabels = [
  "ダッシュボード",
  "アラート",
  "在庫",
  "商品",
  "発注",
  "帳票",
  "取り込み",
];

afterEach(() => {
  location.hash = "#/dashboard";
  vi.clearAllMocks();
});

describe("App menu", () => {
  it("lists the approved desktop and mobile entries without 店舗 and keeps the stores route", async () => {
    location.hash = "#/stores";
    render(<App />);

    expect(await screen.findByText("stores-screen")).toBeTruthy();

    const navigation = screen.getByRole("navigation", { name: "メニュー" });
    expect(
      within(navigation)
        .getAllByRole("button")
        .map((button) => button.textContent?.trim()),
    ).toEqual([...primaryLabels, "組織", "利用者", "ロール"]);
    expect(
      within(navigation)
        .getByRole("group", { name: "設定" })
        .querySelectorAll("button"),
    ).toHaveLength(3);
    expect(
      Array.from(
        within(navigation)
          .getByRole("group", { name: "設定" })
          .querySelectorAll("button"),
      ).map((button) => button.textContent?.trim()),
    ).toEqual(["組織", "利用者", "ロール"]);

    const mobileLabels = screen
      .getAllByRole("button")
      .filter((button) => button.classList.contains("shrink-0"))
      .map((button) => button.textContent?.trim());
    expect(mobileLabels).toEqual([...primaryLabels, "組織", "利用者", "ロール"]);
    expect(screen.queryAllByRole("button", { name: "店舗" })).toHaveLength(0);
  });

  it("shows the audit-log menu only when the feature and permission are available", () => {
    render(<App initialAuthUser={{ userId: "user-1", displayName: "利用者", permissions: ["audit-log-viewing"], auditLogAvailable: true }} />);

    expect(within(screen.getByRole("navigation", { name: "メニュー" })).getByRole("button", { name: "監査ログ" })).toBeVisible();
  });

  it.each([
    { auditLogAvailable: false, permissions: ["audit-log-viewing"] },
    { auditLogAvailable: true, permissions: [] },
  ])("does not render a direct audit-log hash without the required access ($auditLogAvailable)", ({ auditLogAvailable, permissions }) => {
    location.hash = "#/audit-logs";
    render(<App initialAuthUser={{ userId: "user-1", displayName: "利用者", permissions, auditLogAvailable }} />);

    expect(screen.queryByText("audit-logs-screen")).toBeNull();
    expect(screen.queryByRole("button", { name: "監査ログ" })).toBeNull();
  });
});
