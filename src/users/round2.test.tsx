import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { UserDetail } from "./adapter/presentation/UserDetail";
import { UserList } from "./adapter/presentation/UserList";

describe("users round 2 acceptance", () => {
  it("opens #/users/{id} from the ordinary list row", () => {
    render(<UserList users={[{ id: "u1", displayName: "利用者", roleId: "field-staff", orgUnitIds: [], disabled: false }]} roles={[]} orgUnits={[]} onInvite={vi.fn()} onSelect={vi.fn()} />);
    fireEvent.click(screen.getByRole("link", { name: "u1" }));
    expect(location.hash).toBe("#/users/u1");
  });

  it("sends roleId and all grouped orgUnitIds when saving detail", async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(<UserDetail user={{ id: "u1", displayName: "利用者", roleId: "field-staff", orgUnitIds: [], disabled: false }} roles={[{ id: "field-staff", name: "現場担当者" }, { id: "cross-manager", name: "横断管理者" }]} orgUnits={[{ id: "store", name: "店舗", orgUnitDisplayName: "店舗", kind: "店舗", parentId: null, tenantId: "T-SAMPLE" }, { id: "book", name: "book", orgUnitDisplayName: "本・コミック", kind: "部署", parentId: "store", tenantId: "T-SAMPLE" }, { id: "magazine", name: "magazine", orgUnitDisplayName: "本・コミック", kind: "部署", parentId: "store", tenantId: "T-SAMPLE" }]} onSave={onSave} onDisable={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("ロール"), { target: { value: "cross-manager" } });
    fireEvent.click(screen.getByLabelText("本・コミック"));
    fireEvent.click(screen.getByRole("button", { name: "保存" }));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith("u1", { roleId: "cross-manager", orgUnitIds: ["book", "magazine"] }));
  });

  it("shows server errors as alert and restores saved controls", async () => {
    const onSave = vi.fn().mockRejectedValue(new Error("保存できません"));
    render(<UserDetail user={{ id: "u1", displayName: "利用者", roleId: "field-staff", orgUnitIds: [], disabled: false }} roles={[{ id: "field-staff", name: "現場担当者" }, { id: "cross-manager", name: "横断管理者" }]} orgUnits={[]} onSave={onSave} onDisable={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("ロール"), { target: { value: "cross-manager" } });
    fireEvent.click(screen.getByRole("button", { name: "保存" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("保存できません"));
    expect((screen.getByLabelText("ロール") as HTMLSelectElement).value).toBe("field-staff");
  });
});
