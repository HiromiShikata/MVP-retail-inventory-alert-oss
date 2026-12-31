import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const { apiMock } = vi.hoisted(() => ({
  apiMock: {
    me: vi.fn(),
    orgUnits: vi.fn(),
    users: vi.fn(),
    roles: vi.fn(),
    inviteUser: vi.fn(),
    updateUser: vi.fn(),
  },
}));
vi.mock("../api/client", () => ({ api: apiMock }));
import Users from "./index";

const userManager = {
  userId: "manager",
  displayName: "Manager",
  permissions: ["user-management"],
};
const noPermissionUser = { userId: "staff", displayName: "Staff", permissions: [] };

afterEach(() => {
  location.hash = "#/users";
  vi.clearAllMocks();
});

describe("users screen while loading and without permission", () => {
  it("shows a visible loading message and no table while the user list is pending", () => {
    apiMock.me.mockResolvedValue(noPermissionUser);
    apiMock.users.mockReturnValue(new Promise(() => undefined));
    apiMock.orgUnits.mockReturnValue(new Promise(() => undefined));
    render(<Users />);

    expect(screen.getByRole("status")).toHaveTextContent("読み込み中");
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByText("名前")).toBeNull();
  });

  it("shows only the permission error, with no empty table, when the list is refused", async () => {
    apiMock.me.mockResolvedValue(noPermissionUser);
    apiMock.users.mockRejectedValue(new Error("権限がありません"));
    apiMock.orgUnits.mockResolvedValue([]);
    apiMock.roles.mockRejectedValue(new Error("権限がありません"));
    render(<Users />);

    expect(await screen.findByRole("alert")).toHaveTextContent("権限がありません");
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByRole("button", { name: "招待" })).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("keeps the user table and invite button for a user with user-management", async () => {
    apiMock.me.mockResolvedValue(userManager);
    apiMock.users.mockResolvedValue([]);
    apiMock.orgUnits.mockResolvedValue([]);
    apiMock.roles.mockResolvedValue([]);
    render(<Users />);

    expect(await screen.findByRole("table")).toBeTruthy();
    expect(screen.getByRole("button", { name: "招待" })).toBeTruthy();
    expect(screen.queryByRole("status")).toBeNull();
  });
});
