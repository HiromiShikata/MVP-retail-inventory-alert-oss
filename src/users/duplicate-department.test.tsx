import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { UserInviteDialog } from "./adapter/presentation/UserInviteDialog";

const units = [
  {
    id: "OU-S-001",
    name: "サンプル店舗A",
    kind: "店舗",
    parentId: null,
    tenantId: "T",
  },
  {
    id: "OU-S-001-magazine",
    name: "magazine",
    kind: "部署",
    parentId: "OU-S-001",
    tenantId: "T",
  },
  {
    id: "OU-S-001-book",
    name: "book",
    kind: "部署",
    parentId: "OU-S-001",
    tenantId: "T",
  },
];

describe("users affiliation options", () => {
  it("offers 本・コミック once under one store", () => {
    render(
      <UserInviteDialog
        open
        id=""
        displayName=""
        roleId="field-staff"
        roleOptions={[{ id: "field-staff", name: "現場担当者" }]}
        orgUnits={units}
        orgUnitIds={[]}
        result={null}
        error={null}
        onChangeId={vi.fn()}
        onChangeDisplayName={vi.fn()}
        onChangeRoleId={vi.fn()}
        onToggleGroup={vi.fn()}
        onSubmit={vi.fn()}
        onCopy={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    expect(
      screen.getAllByRole("checkbox", { name: "本・コミック" }),
    ).toHaveLength(1);
  });
});
