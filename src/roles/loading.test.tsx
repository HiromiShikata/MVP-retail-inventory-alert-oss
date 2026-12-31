import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const { apiMock } = vi.hoisted(() => ({
  apiMock: { roles: vi.fn(), createRole: vi.fn(), updateRole: vi.fn() },
}));
vi.mock("../api/client", () => ({ api: apiMock }));
import Roles from "./index";

afterEach(() => {
  location.hash = "#/roles";
  vi.clearAllMocks();
});

describe("roles screen while loading", () => {
  it("shows a visible loading message and no create action while the list is pending", () => {
    apiMock.roles.mockReturnValue(new Promise(() => undefined));
    render(<Roles />);

    expect(screen.getByRole("status")).toHaveTextContent("読み込み中");
    expect(screen.queryByRole("link", { name: "ロールを作成" })).toBeNull();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it.each(["#/roles/new", "#/roles/custom-role"])(
    "shows no role form, save or delete action on %s while the list is pending",
    (hash) => {
      apiMock.roles.mockReturnValue(new Promise(() => undefined));
      location.hash = hash;
      render(<Roles />);

      expect(screen.getByRole("status")).toHaveTextContent("読み込み中");
      expect(screen.queryByLabelText("ロール名")).toBeNull();
      expect(screen.queryByRole("button", { name: "保存" })).toBeNull();
      expect(screen.queryByRole("button", { name: "削除" })).toBeNull();
    },
  );
});
