import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { UserDetail } from "./adapter/presentation/UserDetail";

describe("users permission message", () => {
  it("shows no permission warning before any action when the user may change roles", () => {
    render(
      <UserDetail
        user={{
          id: "u1",
          displayName: "利用者",
          orgUnitIds: ["X"],
          roleId: "field-staff",
          disabled: false,
        }}
        roles={[{ id: "field-staff", name: "現場担当者" }]}
        orgUnits={[
          { id: "X", name: "X", kind: "店舗", parentId: null, tenantId: "A" },
        ]}
        onSave={vi.fn().mockResolvedValue(undefined)}
        onDisable={vi.fn().mockResolvedValue(undefined)}
      />,
    );

    expect(
      screen.queryByText("この利用者を変更する権限がありません"),
    ).toBeNull();
  });
});
