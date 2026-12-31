import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { OrgPanel } from "./adapter/presentation/OrgPanel";

const units = [
  {
    id: "X",
    name: "X",
    displayName: "X",
    code: "OU-X",
    kind: "店舗",
    parentId: null,
    tenantId: "A",
  },
  {
    id: "Y",
    name: "Y",
    displayName: "Y",
    code: "OU-Y",
    kind: "店舗",
    parentId: null,
    tenantId: "A",
  },
] as never;

describe("org round 2 acceptance", () => {
  it("renders department display names without internal codes", () => {
    render(
      <OrgPanel
        units={units}
        users={[]}
        onCreate={vi.fn()}
        onRename={vi.fn()}
        onMove={vi.fn()}
        onDelete={vi.fn()}
      />,
    );

    expect(screen.getByText("X")).toBeVisible();
    expect(document.body.textContent).not.toContain("OU-X");
    expect(document.body.textContent).not.toContain("OU-Y");
  });

  it("issues the accepted add, rename, move and delete payloads from the ellipsis menu", async () => {
    const onCreate = vi.fn().mockResolvedValue({});
    const onRename = vi.fn().mockResolvedValue({});
    const onMove = vi.fn().mockResolvedValue({});
    const onDelete = vi.fn().mockResolvedValue({});
    render(
      <OrgPanel
        units={units}
        users={[]}
        onCreate={onCreate}
        onRename={onRename}
        onMove={onMove}
        onDelete={onDelete}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Xの操作メニュー" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "追加" }));
    fireEvent.change(screen.getByLabelText("追加"), {
      target: { value: "新しい部署" },
    });
    fireEvent.click(screen.getByRole("button", { name: "保存" }));
    expect(onCreate).toHaveBeenCalledWith({
      parentId: "X",
      name: "新しい部署",
      kind: "部署",
    });

    fireEvent.click(screen.getByRole("menuitem", { name: "名前を変更" }));
    fireEvent.change(screen.getByLabelText("名前を変更"), {
      target: { value: "X改名" },
    });
    fireEvent.click(screen.getByRole("button", { name: "保存" }));
    expect(onRename).toHaveBeenCalledWith("X", { name: "X改名", kind: "店舗" });

    fireEvent.click(screen.getByRole("menuitem", { name: "移動" }));
    fireEvent.change(screen.getByLabelText("移動"), { target: { value: "Y" } });
    fireEvent.click(screen.getByRole("button", { name: "保存" }));
    expect(onMove).toHaveBeenCalledWith("X", "Y");

    fireEvent.click(screen.getByRole("menuitem", { name: "削除" }));
    await vi.waitFor(() => expect(onDelete).toHaveBeenCalledWith("X"));
  });

  it("disables deletion when a node has children or affiliations", () => {
    render(
      <OrgPanel
        units={[
          {
            id: "parent",
            name: "親",
            kind: "店舗",
            parentId: null,
            tenantId: "A",
          },
          {
            id: "child",
            name: "子",
            kind: "部署",
            parentId: "parent",
            tenantId: "A",
          },
          {
            id: "assigned",
            name: "所属あり",
            kind: "部署",
            parentId: null,
            tenantId: "A",
          },
          {
            id: "empty",
            name: "空",
            kind: "部署",
            parentId: null,
            tenantId: "A",
          },
        ]}
        users={[{ id: "u1", displayName: "担当者", orgUnitIds: ["assigned"] }]}
        onCreate={vi.fn()}
        onRename={vi.fn()}
        onMove={vi.fn()}
        onDelete={vi.fn()}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: "親の操作メニュー" }));
    expect(screen.getByRole("menuitem", { name: "削除" })).toBeDisabled();
    fireEvent.click(
      screen.getByRole("button", { name: "所属ありの操作メニュー" }),
    );
    expect(screen.getByRole("menuitem", { name: "削除" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "空の操作メニュー" }));
    expect(screen.getByRole("menuitem", { name: "削除" })).toBeEnabled();
  });
});
