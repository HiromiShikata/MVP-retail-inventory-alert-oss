import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { UserInviteDialog } from "./UserInviteDialog";

const manyStores = Array.from({ length: 12 }, (_, index) => ({
  id: `store-${index}`,
  name: `店舗${index}`,
  orgUnitDisplayName: `店舗${index}`,
  kind: "店舗",
  parentId: null,
  tenantId: "A",
}));

describe("UserInviteDialog layout", () => {
  it("keeps the affiliation list in its own scroll area so the confirm and cancel buttons stay on screen", () => {
    render(
      <UserInviteDialog
        open
        id=""
        displayName=""
        roleId=""
        roleOptions={[{ id: "r", name: "現場担当者" }]}
        orgUnits={manyStores}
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

    const legend = screen.getByText("所属");
    const scrollArea = legend.closest("fieldset")?.querySelector<HTMLElement>("[data-affiliation-scroll]");
    if (!scrollArea) throw new Error("affiliation scroll area is missing");
    expect(scrollArea.className).toContain("overflow-y-auto");
    expect(scrollArea.className).toMatch(/max-h-/);
    expect(scrollArea.querySelectorAll("fieldset").length).toBe(manyStores.length);
    const submit = screen.getByRole("button", { name: "招待を送信" });
    const cancel = screen.getByRole("button", { name: "キャンセル" });
    expect(scrollArea.contains(submit)).toBe(false);
    expect(scrollArea.contains(cancel)).toBe(false);
    expect(scrollArea.compareDocumentPosition(submit) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(scrollArea.compareDocumentPosition(cancel) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
