import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const { apiMock } = vi.hoisted(() => ({
  apiMock: {
    me: vi.fn(),
    stores: vi.fn().mockResolvedValue([]),
    roles: vi.fn(),
    alerts: vi.fn().mockResolvedValue([]),
    products: vi.fn().mockResolvedValue([]),
    orders: vi.fn().mockResolvedValue([]),
    vouchers: vi.fn().mockResolvedValue([]),
    overview: vi.fn().mockResolvedValue({ qualifies: true, nodes: [] }),
    alertSummary: vi.fn().mockResolvedValue({ sellThroughRate: null, crossRatio: null }),
  },
}));

vi.mock("../api/client", () => ({ api: apiMock }));
import { App } from "../App";
import Roles from "./index";

const authUser = {
  userId: "owner-user",
  displayName: "Owner",
  roleId: "owner",
  permissions: ["role-management"],
  tenantId: "A",
  tenantName: "SAMPLE",
};

const roles = [
  { id: "owner", name: "Owner", kind: "owner" as const, permissions: ["user-management"], userCount: 2 },
  { id: "custom-role", name: "店舗担当", kind: "custom" as const, permissions: ["ordering"], userCount: 3 },
];

const renderRoles = (hash: string) => {
  apiMock.me.mockResolvedValue(authUser);
  location.hash = hash;
  render(<App />);
  window.dispatchEvent(new HashChangeEvent("hashchange"));
};

afterEach(() => {
  location.hash = "#/alerts";
  vi.clearAllMocks();
});

describe("roles acceptance behavior", () => {
  it("shows the create button and role table when the list succeeds", async () => {
    apiMock.roles.mockResolvedValue(roles);
    render(<Roles />);

    expect(await screen.findByRole("link", { name: "ロールを作成" })).toBeVisible();
    expect(screen.getByRole("table")).toBeVisible();
    expect(screen.getByText("店舗担当")).toBeVisible();
  });

  it.each(["#/roles", "#/roles/custom-role"])(
    "shows only the permission error when the role request fails on %s",
    async (hash) => {
      apiMock.roles.mockRejectedValue(new Error("権限がありません"));
      renderRoles(hash);

      expect(await screen.findByRole("alert")).toHaveTextContent("権限がありません");
      expect(screen.queryByRole("button", { name: "ロールを作成" })).toBeNull();
      expect(screen.queryByRole("table")).toBeNull();
      expect(screen.queryByLabelText("ロール名")).toBeNull();
    },
  );
});
