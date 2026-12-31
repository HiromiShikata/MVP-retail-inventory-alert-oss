import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { UserDetail } from "./UserDetail";

const units = [
  { id: "store", name: "店舗", orgUnitDisplayName: "店舗", kind: "店舗", parentId: null, tenantId: "T-SAMPLE" },
  { id: "book", name: "book", orgUnitDisplayName: "本・コミック", kind: "部署", parentId: "store", tenantId: "T-SAMPLE" },
  { id: "magazine", name: "magazine", orgUnitDisplayName: "本・コミック", kind: "部署", parentId: "store", tenantId: "T-SAMPLE" },
];

describe("saved user role and affiliation detail", () => {
  it("shows saved values and restores them after a failed save", async () => {
    const onSave = vi.fn().mockRejectedValue(new Error("保存できません"));
    render(<UserDetail user={{ id: "taro.test", displayName: "テスト太郎", roleId: "field-staff", orgUnitIds: ["magazine"], disabled: false }} roles={[{ id: "field-staff", name: "現場担当者" }, { id: "cross-manager", name: "横断管理者" }]} orgUnits={units} onSave={onSave} onDisable={vi.fn()} />);
    expect((screen.getByLabelText("ロール") as HTMLSelectElement).value).toBe("field-staff");
    expect(screen.getByLabelText("本・コミック")).not.toBeChecked();
    fireEvent.change(screen.getByLabelText("ロール"), { target: { value: "cross-manager" } });
    fireEvent.click(screen.getByRole("button", { name: "保存" }));
    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("保存できません"));
    expect((screen.getByLabelText("ロール") as HTMLSelectElement).value).toBe("field-staff");
    expect(screen.getByLabelText("本・コミック")).not.toBeChecked();
  });

  it("uses disable and enable actions without deleting the user", async () => {
    const onDisable = vi.fn().mockResolvedValue(undefined);
    const { rerender } = render(<UserDetail user={{ id: "u1", displayName: "利用者", roleId: "field-staff", orgUnitIds: [], disabled: false }} roles={[]} orgUnits={[]} onSave={vi.fn()} onDisable={onDisable} />);
    fireEvent.click(screen.getByRole("button", { name: "無効化" }));
    await waitFor(() => expect(onDisable).toHaveBeenCalledWith("u1", true));
    rerender(<UserDetail user={{ id: "u1", displayName: "利用者", roleId: "field-staff", orgUnitIds: [], disabled: true }} roles={[]} orgUnits={[]} onSave={vi.fn()} onDisable={onDisable} />);
    expect(screen.getByRole("button", { name: "有効化" })).toBeVisible();
  });
});
