import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { UserList } from "./UserList";

describe("UserList", () => {
  it("shows the supplied role name for an ordinary user", () => {
    render(
      <UserList
        users={[{
          id: "ordinary-user",
          displayName: "利用者",
          roleId: "field-staff",
          orgUnitIds: [],
          disabled: false,
        }]}
        roles={[{ id: "field-staff", name: "現場担当者" }]}
        orgUnits={[]}
        onSelect={vi.fn()}
      />,
    );

    expect(screen.getByRole("cell", { name: "現場担当者" })).toBeVisible();
  });

  it("shows SuperAdmin for a super-admin user even when the role is not listed", () => {
    render(
      <UserList
        users={[{
          id: "super-admin-user",
          displayName: "SuperAdmin 利用者",
          roleId: "super-admin",
          orgUnitIds: [],
          disabled: false,
        }]}
        roles={[]}
        orgUnits={[]}
        onSelect={vi.fn()}
      />,
    );

    expect(screen.getByRole("cell", { name: "SuperAdmin" })).toBeVisible();
  });

  it("shows display names for departments with their store prefix", () => {
    render(
      <UserList
        users={[
          {
            id: "user-1",
            displayName: "利用者",
            roleId: "field-staff",
            orgUnitIds: ["book", "magazine"],
            disabled: false,
          },
        ]}
        roles={[]}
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
        ]}
        onSelect={vi.fn()}
      />,
    );

    const affiliation = screen.getByRole("cell", {
      name: "テスト店舗 本・コミック",
    });
    expect(affiliation).toHaveTextContent("テスト店舗 本・コミック");
    expect(affiliation).not.toHaveTextContent("book");
    expect(affiliation).not.toHaveTextContent("magazine");
  });

  it("shows disabled users in the ordinary table and opens detail from the row link", () => {
    render(
      <UserList
        users={[
          {
            id: "disabled-user",
            displayName: "停止中",
            roleId: "field-staff",
            orgUnitIds: ["book"],
            disabled: true,
          },
        ]}
        roles={[]}
        orgUnits={[]}
        onInvite={vi.fn()}
        onSelect={vi.fn()}
      />,
    );
    expect(screen.getByRole("columnheader", { name: "ID" })).toBeVisible();
    expect(screen.getByRole("columnheader", { name: "状態" })).toBeVisible();
    expect(screen.getByText("無効")).toBeVisible();
    expect(screen.queryByRole("combobox")).toBeNull();
    fireEvent.click(screen.getByRole("link", { name: "disabled-user" }));
    expect(location.hash).toBe("#/users/disabled-user");
  });
});
