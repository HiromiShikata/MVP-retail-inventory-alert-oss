import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const { apiMock } = vi.hoisted(() => ({
  apiMock: {
    me: vi.fn(),
    stores: vi.fn().mockResolvedValue([]),
    overview: vi.fn().mockResolvedValue({ qualifies: true, nodes: [] }),
    orgUnits: vi.fn(),
    users: vi.fn(),
    roles: vi.fn(),
    inviteUser: vi.fn(),
    updateUser: vi.fn(),
    alerts: vi.fn().mockResolvedValue([]),
    products: vi.fn().mockResolvedValue([]),
    orders: vi.fn().mockResolvedValue([]),
    vouchers: vi.fn().mockResolvedValue([]),
    alertSummary: vi
      .fn()
      .mockResolvedValue({ sellThroughRate: null, crossRatio: null, productsWithoutCostCount: 0 }),
  },
}));
vi.mock("../api/client", () => ({ api: apiMock }));
import { App } from "../App";

const roles = [
  {
    id: "owner",
    name: "Owner",
    kind: "owner" as const,
    permissions: ["user-management"],
    userCount: 1,
  },
  {
    id: "custom-role",
    name: "店舗担当",
    kind: "custom" as const,
    permissions: [],
    userCount: 1,
  },
];
const units = [
  {
    id: "company",
    name: "SAMPLE",
    orgUnitDisplayName: "SAMPLE",
    kind: "会社",
    parentId: null,
    tenantId: "A",
  },
  {
    id: "store",
    name: "テスト店舗",
    orgUnitDisplayName: "テスト店舗",
    kind: "店舗",
    parentId: "company",
    tenantId: "A",
  },
  {
    id: "second-store",
    name: "サンプル店舗H",
    orgUnitDisplayName: "サンプル店舗H",
    kind: "店舗",
    parentId: "company",
    tenantId: "A",
  },
  { id: "book", name: "book", kind: "部署", parentId: "store", tenantId: "A" },
  {
    id: "magazine",
    name: "magazine",
    kind: "部署",
    parentId: "store",
    tenantId: "A",
  },
  {
    id: "game",
    name: "game",
    orgUnitDisplayName: "ゲーム",
    kind: "部署",
    parentId: "second-store",
    tenantId: "A",
  },
];
const users = [
  {
    id: "taro.test",
    displayName: "テスト太郎",
    roleId: "owner",
    orgUnitIds: ["book"],
    disabled: false,
    tenantId: "A",
  },
  {
    id: "disabled-user",
    displayName: "無効利用者",
    roleId: "custom-role",
    orgUnitIds: ["magazine"],
    disabled: true,
    tenantId: "A",
  },
];
const setup = (permissions = ["user-management"]) => {
  apiMock.me.mockResolvedValue({
    userId: "manager",
    displayName: "管理者",
    roleId: "owner",
    permissions,
    tenantId: "A",
    tenantName: "SAMPLE",
  });
  apiMock.orgUnits.mockResolvedValue(units);
  apiMock.users.mockResolvedValue(users);
  apiMock.roles.mockResolvedValue(roles);
  location.hash = "#/users";
  render(<App />);
};
afterEach(() => {
  location.hash = "#/alerts";
  vi.clearAllMocks();
});

describe("users page", () => {
  it("shows the ordinary user table with names, disabled rows, and no inline selects", async () => {
    setup();
    expect(
      await screen.findByRole("columnheader", { name: "ID" }),
    ).toBeVisible();
    for (const header of ["名前", "ロール", "所属", "状態"])
      expect(screen.getByRole("columnheader", { name: header })).toBeVisible();
    expect(screen.getByText("テスト太郎")).toBeVisible();
    expect(screen.getByText("無効利用者")).toBeVisible();
    expect(screen.getByText("Owner")).toBeVisible();
    expect(screen.getByText("無効")).toBeVisible();
    expect(
      within(screen.getByRole("table")).queryByRole("combobox"),
    ).toBeNull();
    expect(
      screen.getByRole("link", { name: "taro.test" }),
    ).toHaveAttribute("href", "#/users/taro.test");
  });

  it("opens user detail from the hash, saves role and grouped affiliations, and reverts controls after a 409", async () => {
    apiMock.updateUser.mockRejectedValue(
      new Error("テナントには有効な Owner が 1 人以上必要です"),
    );
    setup();
    location.hash = "#/users/taro.test";
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    const role = await screen.findByRole("combobox", { name: "ロール" });
    fireEvent.change(role, { target: { value: "custom-role" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "本・コミック" }));
    fireEvent.click(screen.getByRole("button", { name: "保存" }));
    await waitFor(() =>
      expect(apiMock.updateUser).toHaveBeenCalledWith("taro.test", {
        roleId: "custom-role",
        orgUnitIds: ["book", "magazine"],
      }),
    );
    expect(screen.getByRole("alert")).toHaveTextContent(
      "テナントには有効な Owner が 1 人以上必要です",
    );
    expect(role).toHaveValue("owner");
    expect(
      screen.getByRole("checkbox", { name: "本・コミック" }),
    ).not.toBeChecked();
  });

  it("disables a user and changes the action to re-enable", async () => {
    apiMock.updateUser.mockResolvedValue({ ...users[0], disabled: true });
    setup();
    location.hash = "#/users/taro.test";
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    fireEvent.click(await screen.findByRole("button", { name: "無効化" }));
    apiMock.users.mockResolvedValue([
      { ...users[0], disabled: true },
      users[1],
    ]);
    await waitFor(() =>
      expect(apiMock.updateUser).toHaveBeenCalledWith("taro.test", {
        disabled: true,
      }),
    );
    expect(await screen.findByRole("button", { name: "有効化" })).toBeVisible();
  });

  it("invites with roles from the API, shows the exact initial password, and copies exactly three lines", async () => {
    const clipboard = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText: clipboard } });
    apiMock.inviteUser.mockResolvedValue({
      id: "new-user",
      displayName: "新利用者",
    });
    setup();
    fireEvent.click(await screen.findByRole("button", { name: "招待" }));
    const dialog = await screen.findByRole("dialog", {
      name: "利用者を招待する",
    });
    expect(
      within(dialog).getByRole("option", { name: "店舗担当" }),
    ).toBeVisible();
    const storeGroup = within(dialog).getByRole("group", { name: "テスト店舗" });
    expect(
      within(storeGroup).getByRole("checkbox", { name: "テスト店舗" }),
    ).toBeVisible();
    expect(
      within(storeGroup).getAllByRole("checkbox", { name: "本・コミック" }),
    ).toHaveLength(1);
    const secondStoreGroup = within(dialog).getByRole("group", {
      name: "サンプル店舗H",
    });
    expect(
      within(secondStoreGroup).getByRole("checkbox", { name: "サンプル店舗H" }),
    ).toBeVisible();
    expect(
      within(secondStoreGroup).getByRole("checkbox", { name: "ゲーム" }),
    ).toBeVisible();
    expect(
      within(storeGroup).queryByRole("checkbox", { name: "SAMPLE" }),
    ).toBeNull();
    expect(
      within(dialog).getByRole("checkbox", { name: "SAMPLE" }),
    ).toBeVisible();
    fireEvent.change(within(dialog).getByLabelText("ID"), {
      target: { value: "new-user" },
    });
    fireEvent.change(within(dialog).getByLabelText("表示名"), {
      target: { value: "新利用者" },
    });
    fireEvent.change(within(dialog).getByLabelText("ロール"), {
      target: { value: "custom-role" },
    });
    fireEvent.click(
      within(storeGroup).getByRole("checkbox", { name: "本・コミック" }),
    );
    fireEvent.click(within(dialog).getByRole("button", { name: "招待を送信" }));
    await waitFor(() =>
      expect(apiMock.inviteUser).toHaveBeenCalledWith(
        expect.objectContaining({
          id: "new-user",
          roleId: "custom-role",
          orgUnitIds: ["book", "magazine"],
        }),
      ),
    );
    const inviteInput = apiMock.inviteUser.mock.calls[0][0];
    expect(inviteInput.initialPassword).toMatch(/^M[0-9a-f]{12}$/);
    const passwordDefinition = within(
      await screen.findByRole("dialog", { name: "招待情報" }),
    ).getByText("ワンタイムパスワード").parentElement;
    expect(passwordDefinition?.querySelector("dd")?.textContent).toBe(
      inviteInput.initialPassword,
    );
    fireEvent.click(
      within(screen.getByRole("dialog", { name: "招待情報" })).getByRole(
        "button",
        { name: "コピー" },
      ),
    );
    expect(clipboard).toHaveBeenCalledWith(
      `${location.origin}\nnew-user\n${inviteInput.initialPassword}`,
    );
    fireEvent.click(screen.getByRole("button", { name: "閉じる" }));
    expect(
      screen.queryByRole("dialog", { name: "利用者を招待する" }),
    ).toBeNull();
  });

  it("shows an invite server error inside the invitation dialog", async () => {
    apiMock.inviteUser.mockRejectedValue(new Error("招待できませんでした"));
    setup();
    fireEvent.click(await screen.findByRole("button", { name: "招待" }));
    const dialog = await screen.findByRole("dialog", {
      name: "利用者を招待する",
    });
    fireEvent.click(within(dialog).getByRole("button", { name: "招待を送信" }));
    await waitFor(() => expect(apiMock.inviteUser).toHaveBeenCalled());
    expect(within(dialog).getByRole("alert")).toHaveTextContent(
      "招待できませんでした",
    );
  });

  it("does not offer invitation without user-management", async () => {
    setup([]);
    await screen.findByRole("columnheader", { name: "ID" });
    expect(screen.queryByRole("button", { name: "招待" })).toBeNull();
  });
});
