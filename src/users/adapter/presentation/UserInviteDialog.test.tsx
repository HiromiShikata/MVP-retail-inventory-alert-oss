import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { UserInviteDialog } from "./UserInviteDialog";
import type { OrgUnit } from "../../../api/client";

const units: OrgUnit[] = [
  { id: "store", name: "店舗", orgUnitDisplayName: "店舗", kind: "店舗", parentId: null, tenantId: "T-SAMPLE" },
  { id: "book", name: "book", orgUnitDisplayName: "本・コミック", kind: "部署", parentId: "store", tenantId: "T-SAMPLE" },
  { id: "magazine", name: "magazine", orgUnitDisplayName: "本・コミック", kind: "部署", parentId: "store", tenantId: "T-SAMPLE" },
];

describe("user invite dialog affiliation contract", () => {
  it("groups departments sharing a display name and sends every selected unit id", async () => {
    const onToggleGroup = vi.fn();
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
        onToggleGroup={onToggleGroup}
        onSubmit={vi.fn()}
        onCopy={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getAllByLabelText("本・コミック")).toHaveLength(1);
    fireEvent.click(screen.getByLabelText("本・コミック"));
    await waitFor(() =>
      expect(onToggleGroup).toHaveBeenCalledWith(["book", "magazine"], true),
    );
  });
});
