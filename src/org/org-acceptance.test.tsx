import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const { apiMock, gates } = vi.hoisted(() => {
  type Unit = { id: string; name: string; kind: string; parentId: string | null; tenantId: string };
  type User = { id: string; displayName: string; orgUnitIds: string[] };
  let resolveUnits: (value: Unit[]) => void = () => {};
  let resolveUsers: (value: User[]) => void = () => {};
  return {
    apiMock: {
      me: vi.fn(),
      stores: vi.fn().mockResolvedValue([]),
      orgStores: vi.fn().mockResolvedValue([]),
      orgUnits: vi.fn(),
      users: vi.fn(),
      alerts: vi.fn().mockResolvedValue([]),
      products: vi.fn().mockResolvedValue([]),
      orders: vi.fn().mockResolvedValue([]),
      vouchers: vi.fn().mockResolvedValue([]),
      alertSummary: vi.fn().mockResolvedValue({ sellThroughRate: null, crossRatio: null }),
    },
    gates: {
      defer: () => {
        const units = new Promise<Unit[]>((resolve) => { resolveUnits = resolve; });
        const users = new Promise<User[]>((resolve) => { resolveUsers = resolve; });
        apiMock.orgUnits.mockReturnValue(units);
        apiMock.users.mockReturnValue(users);
      },
      resolve: () => {
        resolveUnits([{ id: "X", name: "テスト店舗", kind: "店舗", parentId: null, tenantId: "A" }]);
        resolveUsers([]);
      },
    },
  };
});

vi.mock("../api/client", () => ({ api: apiMock }));
import { App } from "../App";

const authUser = {
  userId: "manager",
  displayName: "管理者",
  roleId: "manager",
  permissions: ["organization-management"],
  tenantId: "A",
  tenantName: "SAMPLE",
};

const renderOrg = () => {
  apiMock.me.mockResolvedValue(authUser);
  location.hash = "#/org";
  render(<App />);
};

afterEach(() => {
  location.hash = "#/alerts";
  vi.clearAllMocks();
});

describe("org acceptance behavior", () => {
  it.each(["orgUnits", "users"])(
    "shows only the permission error when the %s request fails",
    async (requestName) => {
      apiMock.orgUnits.mockResolvedValue([{ id: "X", name: "テスト店舗", kind: "店舗", parentId: null, tenantId: "A" }]);
      apiMock.users.mockResolvedValue([]);
      const rejected = Promise.reject(new Error("権限がありません"));
      rejected.catch(() => {});
      apiMock[requestName as "orgUnits" | "users"].mockReturnValue(rejected);
      renderOrg();

      expect(await screen.findByRole("alert")).toHaveTextContent("権限がありません");
      expect(screen.queryByText("テスト店舗")).toBeNull();
      expect(screen.queryByText("所属する利用者はいません")).toBeNull();
    },
  );

  it("shows a loading placeholder before org data and the empty member message after it loads", async () => {
    gates.defer();
    renderOrg();

    expect(screen.getAllByTestId("loading-placeholder")[0]).toBeVisible();
    expect(screen.queryByText("所属する利用者はいません")).toBeNull();

    gates.resolve();
    expect(await screen.findByText("組織の利用者")).toBeVisible();
    expect(screen.getByText("所属する利用者はいません")).toBeVisible();
  });

  it("lists a loaded unit member by display name", async () => {
    apiMock.orgUnits.mockResolvedValue([{ id: "X", name: "テスト店舗", kind: "店舗", parentId: null, tenantId: "A" }]);
    apiMock.users.mockResolvedValue([{ id: "u1", displayName: "担当者", orgUnitIds: ["X"] }]);
    renderOrg();

    expect(await screen.findByText("テスト店舗")).toBeVisible();
    expect(screen.getByText("担当者")).toBeVisible();
  });
});
