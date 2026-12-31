import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { OrgPanel } from "./OrgPanel";

const units = [
  { id: "store", name: "店舗", kind: "店舗", parentId: null, tenantId: "A" },
  { id: "department", name: "部署", kind: "部署", parentId: "store", tenantId: "A" },
];

type CreateHandler = (input: { parentId: string; name: string; kind: string }) => Promise<unknown>;
type RenameHandler = (id: string, input: { name: string; kind: string }) => Promise<unknown>;
type MoveHandler = (id: string, parentId: string) => Promise<unknown>;

const renderPanel = (handlers: {
  onCreate?: CreateHandler;
  onRename?: RenameHandler;
  onMove?: MoveHandler;
}) => render(
  <OrgPanel
    units={units}
    users={[]}
    onCreate={handlers.onCreate ?? (async () => ({}))}
    onRename={handlers.onRename ?? (async () => ({}))}
    onMove={handlers.onMove ?? (async () => ({}))}
    onDelete={vi.fn().mockResolvedValue({})}
  />,
);

describe("OrgPanel node operation menus", () => {
  it("uses the selected node for add when its menu is opened", () => {
    const onCreate = vi.fn().mockResolvedValue({});
    renderPanel({ onCreate });
    fireEvent.click(screen.getByRole("button", { name: "部署" }));
    fireEvent.click(screen.getByRole("button", { name: "部署の操作メニュー" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "追加" }));
    fireEvent.change(screen.getByLabelText("追加"), { target: { value: "子部署" } });
    fireEvent.click(screen.getByRole("button", { name: "保存" }));

    expect(onCreate).toHaveBeenCalledWith({ parentId: "department", name: "子部署", kind: "部署" });
  });

  it("uses the selected node for rename when its menu is opened", () => {
    const onRename = vi.fn().mockResolvedValue({});
    renderPanel({ onRename });
    fireEvent.click(screen.getByRole("button", { name: "部署" }));
    fireEvent.click(screen.getByRole("button", { name: "部署の操作メニュー" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "名前を変更" }));
    fireEvent.change(screen.getByLabelText("名前を変更"), { target: { value: "新部署" } });
    fireEvent.click(screen.getByRole("button", { name: "保存" }));

    expect(onRename).toHaveBeenCalledWith("department", { name: "新部署", kind: "部署" });
  });

  it("uses the selected node for move when its menu is opened", () => {
    const onMove = vi.fn().mockResolvedValue({});
    renderPanel({ onMove });
    fireEvent.click(screen.getByRole("button", { name: "部署" }));
    fireEvent.click(screen.getByRole("button", { name: "部署の操作メニュー" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "移動" }));
    fireEvent.change(screen.getByLabelText("移動"), { target: { value: "store" } });
    fireEvent.click(screen.getByRole("button", { name: "保存" }));

    expect(onMove).toHaveBeenCalledWith("department", "store");
  });

  it("creates a child of the node whose menu was opened", () => {
    const onCreate = vi.fn().mockResolvedValue({});
    renderPanel({ onCreate });
    fireEvent.click(screen.getByRole("button", { name: "部署" }));
    fireEvent.click(screen.getByRole("button", { name: "店舗の操作メニュー" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "追加" }));
    fireEvent.change(screen.getByLabelText("追加"), { target: { value: "新部署" } });
    fireEvent.click(screen.getByRole("button", { name: "保存" }));

    expect(onCreate).toHaveBeenCalledWith({ parentId: "store", name: "新部署", kind: "部署" });
  });

  it("renames the node whose menu was opened", () => {
    const onRename = vi.fn().mockResolvedValue({});
    renderPanel({ onRename });
    fireEvent.click(screen.getByRole("button", { name: "部署" }));
    fireEvent.click(screen.getByRole("button", { name: "店舗の操作メニュー" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "名前を変更" }));
    fireEvent.change(screen.getByLabelText("名前を変更"), { target: { value: "新店舗" } });
    fireEvent.click(screen.getByRole("button", { name: "保存" }));

    expect(onRename).toHaveBeenCalledWith("store", { name: "新店舗", kind: "店舗" });
  });

  it("moves the node whose menu was opened", () => {
    const onMove = vi.fn().mockResolvedValue({});
    renderPanel({ onMove });
    fireEvent.click(screen.getByRole("button", { name: "部署" }));
    fireEvent.click(screen.getByRole("button", { name: "店舗の操作メニュー" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "移動" }));
    fireEvent.change(screen.getByLabelText("移動"), { target: { value: "department" } });
    fireEvent.click(screen.getByRole("button", { name: "保存" }));

    expect(onMove).toHaveBeenCalledWith("store", "department");
  });

  it("keeps the add dialog target after its menu is closed", () => {
    const onCreate = vi.fn().mockResolvedValue({});
    renderPanel({ onCreate });
    fireEvent.click(screen.getByRole("button", { name: "部署の操作メニュー" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "追加" }));
    fireEvent.click(screen.getByRole("button", { name: "部署の操作メニュー" }));
    fireEvent.change(screen.getByLabelText("追加"), { target: { value: "新部署" } });
    fireEvent.click(screen.getByRole("button", { name: "保存" }));

    expect(onCreate).toHaveBeenCalledWith({ parentId: "department", name: "新部署", kind: "部署" });
  });

  it("keeps the rename dialog target after another node is selected", () => {
    const onRename = vi.fn().mockResolvedValue({});
    renderPanel({ onRename });
    fireEvent.click(screen.getByRole("button", { name: "部署の操作メニュー" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "名前を変更" }));
    fireEvent.click(screen.getByRole("button", { name: "店舗" }));
    fireEvent.change(screen.getByLabelText("名前を変更"), { target: { value: "新部署" } });
    fireEvent.click(screen.getByRole("button", { name: "保存" }));

    expect(onRename).toHaveBeenCalledWith("department", { name: "新部署", kind: "部署" });
  });

  it("keeps the move dialog target after another node menu is opened", () => {
    const onMove = vi.fn().mockResolvedValue({});
    renderPanel({ onMove });
    fireEvent.click(screen.getByRole("button", { name: "部署の操作メニュー" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "移動" }));
    fireEvent.click(screen.getByRole("button", { name: "店舗の操作メニュー" }));
    fireEvent.change(screen.getByLabelText("移動"), { target: { value: "store" } });
    fireEvent.click(screen.getByRole("button", { name: "保存" }));

    expect(onMove).toHaveBeenCalledWith("department", "store");
  });
});

describe("OrgPanel tree pane while data loads", () => {
  it("lists the organization tree once the data is loaded", () => {
    renderPanel({});
    expect(screen.getByRole("button", { name: "店舗" })).toBeTruthy();
  });

  it("shows a loading placeholder in the tree pane before the data is loaded", () => {
    render(
      <OrgPanel
        units={[]}
        users={[]}
        loaded={false}
        onCreate={vi.fn().mockResolvedValue({})}
        onRename={vi.fn().mockResolvedValue({})}
        onMove={vi.fn().mockResolvedValue({})}
        onDelete={vi.fn().mockResolvedValue({})}
      />,
    );
    expect(screen.getAllByTestId("loading-placeholder")).toHaveLength(2);
  });
});
