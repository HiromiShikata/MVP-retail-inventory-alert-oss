import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const { apiMock } = vi.hoisted(() => ({
  apiMock: {
    me: vi.fn(),
    stores: vi.fn().mockResolvedValue([]),
    orgStores: vi.fn().mockResolvedValue([]),
    overview: vi.fn().mockResolvedValue({ qualifies: true, nodes: [] }),
    orgUnits: vi.fn().mockResolvedValue([]),
    users: vi.fn().mockResolvedValue([]),
    alerts: vi.fn().mockResolvedValue([]),
    products: vi.fn().mockResolvedValue([]),
    alertSummary: vi
      .fn()
      .mockResolvedValue({ sellThroughRate: null, crossRatio: null, productsWithoutCostCount: 0 }),
    orders: vi.fn().mockResolvedValue([]),
    vouchers: vi.fn().mockResolvedValue([]),
  },
}));

vi.mock("../api/client", () => ({ api: apiMock }));
import { App } from "../App";

afterEach(() => {
  location.hash = "#/alerts";
  vi.clearAllMocks();
});

describe("four-screen navigation", () => {
  it.each([
    ["org", "組織", ["organization-management"]],
    ["users", "利用者", ["user-management"]],
  ] as const)(
    "shows %s only when its permission is present",
    async (screenName, label, permissions) => {
      apiMock.me.mockResolvedValue({
        userId: "manager",
        displayName: "管理者",
        roleId: "manager",
        permissions,
        tenantId: "A",
        tenantName: "SAMPLE",
      });
      location.hash = `#/${screenName}`;
      const first = render(<App />);

      const [entry] = await screen.findAllByRole("button", { name: label });
      expect(entry).toBeVisible();
      first.unmount();

      apiMock.me.mockResolvedValue({
        userId: "staff",
        displayName: "担当者",
        roleId: "staff",
        permissions: [],
        tenantId: "A",
        tenantName: "SAMPLE",
      });
      location.hash = "#/alerts";
      render(<App />);
      await waitFor(() =>
        expect(screen.queryAllByRole("button", { name: label })).toHaveLength(
          0,
        ),
      );
    },
  );

  it("shows the import entry only for users with the data-import permission", async () => {
    apiMock.me.mockResolvedValue({
      userId: "staff",
      displayName: "担当者",
      roleId: "staff",
      permissions: [],
      tenantId: "A",
      tenantName: "SAMPLE",
    });
    location.hash = "#/alerts";
    const first = render(<App />);

    await screen.findByRole("combobox", { name: "店舗" });
    expect(
      screen.queryAllByRole("button", { name: "取り込み", hidden: true }),
    ).toHaveLength(0);
    first.unmount();

    apiMock.me.mockResolvedValue({
      userId: "manager",
      displayName: "管理者",
      roleId: "manager",
      permissions: ["data-import"],
      tenantId: "A",
      tenantName: "SAMPLE",
    });
    render(<App />);

    await screen.findByRole("combobox", { name: "店舗" });
    expect(
      screen.getAllByRole("button", { name: "取り込み", hidden: true }),
    ).toHaveLength(2);
  });

  it("shows the tenant selector only for a superuser", async () => {
    apiMock.me.mockResolvedValue({
      userId: "super",
      displayName: "サンプル管理者",
      roleId: "superuser",
      permissions: ["tenant-switching"],
      tenantId: null,
      tenantName: null,
    });
    location.hash = "#/alerts";
    const { unmount } = render(<App />);
    expect(
      await screen.findByRole("combobox", { name: "テナント" }),
    ).toBeVisible();
    unmount();

    apiMock.me.mockResolvedValue({
      userId: "admin",
      displayName: "管理者",
      roleId: "tenant-admin",
      permissions: [],
      tenantId: "A",
      tenantName: "SAMPLE",
    });
    render(<App />);
    await screen.findByRole("combobox", { name: "店舗" });
    expect(screen.queryByRole("combobox", { name: "テナント" })).toBeNull();
  });
});
