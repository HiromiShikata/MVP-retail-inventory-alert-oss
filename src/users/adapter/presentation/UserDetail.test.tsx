import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { UserDetail } from "./UserDetail";

const user = {
  id: "taro.test",
  displayName: "テスト太郎",
  roleId: "field-staff",
  orgUnitIds: ["book"],
  disabled: false,
};
const units = [
  {
    id: "book",
    name: "book",
    orgUnitDisplayName: "本・コミック",
    kind: "部署",
    parentId: "store",
    tenantId: "T-SAMPLE",
  },
  {
    id: "magazine",
    name: "magazine",
    orgUnitDisplayName: "本・コミック",
    kind: "部署",
    parentId: "store",
    tenantId: "T-SAMPLE",
  },
];

describe("UserDetail", () => {
  it("shows and saves an ordinary user's selected role", async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(
      <UserDetail
        user={user}
        roles={[{ id: "field-staff", name: "現場担当者" }]}
        orgUnits={[]}
        onSave={onSave}
        onDisable={vi.fn()}
      />,
    );

    const roleSelect = screen.getByLabelText("ロール") as HTMLSelectElement;
    expect(roleSelect).toBeEnabled();
    expect(roleSelect.value).toBe("field-staff");
    expect(screen.getByRole("option", { name: "現場担当者" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "保存" }));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(user.id, {
      roleId: "field-staff",
      orgUnitIds: ["book"],
    }));
  });

  it("shows SuperAdmin and disables the role selector for a super-admin user", async () => {
    const superAdminUser = { ...user, roleId: "super-admin" };
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(
      <UserDetail
        user={superAdminUser}
        roles={[]}
        orgUnits={[]}
        onSave={onSave}
        onDisable={vi.fn()}
      />,
    );

    const roleSelect = screen.getByLabelText("ロール") as HTMLSelectElement;
    expect(screen.getByRole("option", { name: "SuperAdmin" })).toBeVisible();
    expect(roleSelect).toBeDisabled();
    expect(roleSelect.value).toBe("super-admin");
    fireEvent.click(screen.getByRole("button", { name: "保存" }));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(superAdminUser.id, {
      roleId: "super-admin",
      orgUnitIds: ["book"],
    }));
  });

  it("groups affiliation checkboxes by store and keeps the company outside those groups", () => {
    render(
      <UserDetail
        user={user}
        roles={[{ id: "field-staff", name: "現場担当者" }]}
        orgUnits={[
          {
            id: "company",
            name: "SAMPLE",
            orgUnitDisplayName: "SAMPLE",
            kind: "会社",
            parentId: null,
            tenantId: "T-SAMPLE",
          },
          {
            id: "store",
            name: "テスト店舗",
            orgUnitDisplayName: "テスト店舗",
            kind: "店舗",
            parentId: "company",
            tenantId: "T-SAMPLE",
          },
          {
            id: "second-store",
            name: "サンプル店舗H",
            orgUnitDisplayName: "サンプル店舗H",
            kind: "店舗",
            parentId: "company",
            tenantId: "T-SAMPLE",
          },
          ...units.filter((unit) => unit.id !== "store"),
          {
            id: "game",
            name: "game",
            orgUnitDisplayName: "ゲーム",
            kind: "部署",
            parentId: "second-store",
            tenantId: "T-SAMPLE",
          },
        ]}
        onSave={vi.fn()}
        onDisable={vi.fn()}
      />,
    );

    const storeGroup = screen.getByRole("group", { name: "テスト店舗" });
    expect(
      within(storeGroup).getByRole("checkbox", { name: "テスト店舗" }),
    ).toBeVisible();
    expect(
      within(storeGroup).getAllByRole("checkbox", { name: "本・コミック" }),
    ).toHaveLength(1);
    const secondStoreGroup = screen.getByRole("group", { name: "サンプル店舗H" });
    expect(
      within(secondStoreGroup).getByRole("checkbox", { name: "サンプル店舗H" }),
    ).toBeVisible();
    expect(
      within(secondStoreGroup).getByRole("checkbox", { name: "ゲーム" }),
    ).toBeVisible();
    expect(screen.getByRole("checkbox", { name: "SAMPLE" })).toBeVisible();
    expect(
      within(storeGroup).queryByRole("checkbox", { name: "SAMPLE" }),
    ).toBeNull();
    expect(
      screen.getAllByRole("checkbox", { name: "本・コミック" }),
    ).toHaveLength(1);
  });

  it("groups aliased departments into one checkbox and restores saved values on error", async () => {
    const onSave = vi.fn().mockRejectedValue(new Error("保存できません"));
    render(
      <UserDetail
        user={user}
        roles={[{ id: "field-staff", name: "現場担当者" }]}
        orgUnits={units}
        onSave={onSave}
        onDisable={vi.fn()}
      />,
    );
    expect(screen.getAllByLabelText("本・コミック")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "保存" }));
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("保存できません"),
    );
    expect((screen.getByLabelText("ロール") as HTMLSelectElement).value).toBe(
      "field-staff",
    );
    expect(
      screen.getByRole("link", { name: "利用者一覧へ戻る" }),
    ).toHaveAttribute("href", "#/users");
  });
});
