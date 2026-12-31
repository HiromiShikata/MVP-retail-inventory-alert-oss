import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OrgPanel } from "./adapter/presentation/OrgPanel";

const { apiMock } = vi.hoisted(() => ({
  apiMock: {
    me: vi.fn(),
    stores: vi.fn().mockResolvedValue([]),
    orgStores: vi.fn().mockResolvedValue([]),
    alerts: vi.fn().mockResolvedValue([]),
    products: vi.fn().mockResolvedValue([]),
    orders: vi.fn().mockResolvedValue([]),
    vouchers: vi.fn().mockResolvedValue([]),
    alertSummary: vi
      .fn()
      .mockResolvedValue({ sellThroughRate: null, crossRatio: null, productsWithoutCostCount: 0 }),
    orgUnits: vi.fn(),
    users: vi.fn(),
    createOrgUnit: vi.fn(),
    renameOrgUnit: vi.fn(),
    moveOrgUnit: vi.fn(),
    deleteOrgUnit: vi.fn(),
  },
}));
vi.mock("../api/client", () => ({ api: apiMock }));
import { App } from "../App";

afterEach(() => {
  location.hash = "#/alerts";
  vi.clearAllMocks();
});

describe("org screen", () => {
  it("uses department display labels in the org tree and selected-node users panel", () => {
    render(
      <OrgPanel
        units={[
          {
            id: "department",
            name: "trading-card",
            kind: "部署",
            parentId: null,
            tenantId: "A",
          },
          {
            id: "store",
            name: "サンプル店舗F",
            kind: "店舗",
            parentId: null,
            tenantId: "A",
          },
        ]}
        users={[
          { id: "u1", displayName: "担当者", orgUnitIds: ["department"] },
        ]}
        onCreate={vi.fn()}
        onRename={vi.fn()}
        onMove={vi.fn()}
        onDelete={vi.fn()}
      />,
    );

    expect(screen.getAllByText("トレカ（新品）")).toHaveLength(2);
    expect(screen.getByText("サンプル店舗F")).toBeVisible();
    expect(screen.queryByText("trading-card")).toBeNull();
    expect(screen.getByText("担当者")).toBeVisible();
  });

  it("offers add, rename, move and delete from the ellipsis menu with the specified API shapes", async () => {
    apiMock.me.mockResolvedValue({
      userId: "manager",
      displayName: "管理者",
      roleId: "manager",
      permissions: ["organization-management"],
      tenantId: "A",
      tenantName: "SAMPLE",
    });
    apiMock.orgUnits.mockResolvedValue([
      { id: "X", name: "テスト店舗", kind: "店舗", parentId: null, tenantId: "A" },
      { id: "X1", name: "文具", kind: "部署", parentId: "X", tenantId: "A" },
    ]);
    apiMock.users.mockResolvedValue([
      { id: "u1", displayName: "担当者", orgUnitIds: ["X"] },
    ]);
    location.hash = "#/org";
    render(<App />);

    fireEvent.click(
      await screen.findByRole("button", { name: "テスト店舗の操作メニュー" }),
    );
    expect(screen.getByRole("menuitem", { name: "追加" })).toBeVisible();
    expect(screen.getByRole("menuitem", { name: "名前を変更" })).toBeVisible();
    expect(screen.getByRole("menuitem", { name: "移動" })).toBeVisible();
    expect(screen.getByRole("menuitem", { name: "削除" })).toBeVisible();
    expect(screen.queryByLabelText(/しきい値/i)).toBeNull();
    expect(screen.getByText("担当者")).toBeVisible();
  });

  it("shows an org mutation error and never renders a threshold input", async () => {
    apiMock.me.mockResolvedValue({
      userId: "manager",
      displayName: "管理者",
      roleId: "manager",
      permissions: ["organization-management"],
      tenantId: "A",
      tenantName: "SAMPLE",
    });
    apiMock.orgUnits.mockResolvedValue([
      { id: "X", name: "テスト店舗", kind: "店舗", parentId: null, tenantId: "A" },
    ]);
    apiMock.createOrgUnit.mockRejectedValue(new Error("通信に失敗しました"));
    location.hash = "#/org";
    render(<App />);
    fireEvent.click(
      await screen.findByRole("button", { name: "テスト店舗の操作メニュー" }),
    );
    fireEvent.click(screen.getByRole("menuitem", { name: "追加" }));
    fireEvent.click(screen.getByRole("button", { name: "保存" }));
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("通信に失敗しました"),
    );
    expect(screen.queryByLabelText(/しきい値/i)).toBeNull();
  });
});
