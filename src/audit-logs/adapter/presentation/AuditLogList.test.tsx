import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AuditLogList } from "./AuditLogList";

const props = {
  items: [{ id: "log-1", kind: "user", target: "user-1", at: "2026-12-20T12:00:00.000Z", actorUserId: "user-1", actorName: "担当者", before: null, after: { disabled: true } }],
  total: 1,
  actors: [{ userId: "user-1", name: "担当者" }],
  kinds: ["user"],
  filters: {},
  limit: 50,
  offset: 0,
  onFiltersChange: vi.fn(),
  loading: false,
  error: null,
};

describe("AuditLogList", () => {
  it("renders the contract table and every accessible filter", () => {
    render(<AuditLogList {...props} />);

    expect(screen.getByLabelText("開始日")).toBeInTheDocument();
    expect(screen.getByLabelText("終了日")).toBeInTheDocument();
    expect(screen.getByLabelText("操作した利用者")).toBeInTheDocument();
    expect(screen.getByLabelText("操作の種類")).toBeInTheDocument();
    expect(screen.getByLabelText("対象")).toBeInTheDocument();
    expect(screen.getAllByRole("columnheader").map((header) => header.textContent)).toEqual(["日時", "利用者", "操作", "対象"]);
    expect(screen.getByRole("row", { name: /担当者.*利用者の変更.*user-1/ })).toBeInTheDocument();
  });

  it("reports changed filters and renders empty, loading, and error states", () => {
    const onFiltersChange = vi.fn();
    const { rerender } = render(<AuditLogList {...props} onFiltersChange={onFiltersChange} />);
    fireEvent.change(screen.getByLabelText("対象"), { target: { value: "order-1" } });
    expect(onFiltersChange).toHaveBeenCalledWith({ target: "order-1" });

    rerender(<AuditLogList {...props} items={[]} total={0} onFiltersChange={onFiltersChange} />);
    expect(screen.getByText("記録はありません")).toBeInTheDocument();
    rerender(<AuditLogList {...props} loading={true} />);
    expect(screen.getByText(/読み込み中/)).toBeInTheDocument();
    rerender(<AuditLogList {...props} error="取得に失敗しました" />);
    expect(screen.getByText("取得に失敗しました")).toBeInTheDocument();
  });

  it.each([
    ["login", "ログイン"],
    ["user", "利用者の変更"],
    ["role", "ロールの変更"],
    ["organization", "組織の変更"],
    ["two-factor-enable", "二要素認証の有効化"],
    ["two-factor-disable", "二要素認証の無効化"],
    ["two-factor-recovery-codes-regenerate", "リカバリーコードの再発行"],
    ["two-factor-requirement-update", "二要素認証の必須設定"],
    ["product", "商品の変更"],
    ["order", "発注"],
    ["voucher", "帳票"],
    ["unknown", "unknown"],
  ])("renders the Japanese label for kind %s in the table and filter", (kind, label) => {
    render(<AuditLogList {...props} kinds={[kind]} items={[{ ...props.items[0], kind }]} />);

    expect(screen.getByRole("cell", { name: label })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: label })).toHaveValue(kind);
  });

  it.each([
    ["login", "actor-name", null, { id: "ignored", displayName: "表示名" }, "actor-name"],
    ["user", "target-user", null, { displayName: "利用者名" }, "利用者名"],
    ["role", "target-role", { name: "ロール名" }, null, "ロール名"],
    ["organization", "target-org", { displayName: "組織表示名", name: "組織名" }, null, "組織表示名"],
    ["product", "target-product", { displayName: "変更前表示名" }, { displayName: "変更後表示名" }, "変更後表示名"],
    ["product", "target-product", { displayName: "変更前表示名" }, { name: "変更後名称" }, "変更後名称"],
    ["product", "target-product", { displayName: "変更前表示名" }, {}, "変更前表示名"],
    ["product", "target-product", { name: "変更前名称" }, {}, "変更前名称"],
    ["product", "target-product", {}, {}, "target-product"],
  ])("renders the human target name for %s", (kind, target, before, after, displayedName) => {
    render(<AuditLogList {...props} items={[{ ...props.items[0], kind, target, before, after, actorName: kind === "login" ? displayedName : "担当者" }]} />);

    const dataRow = screen.getAllByRole("row")[1];
    expect(within(dataRow).getAllByRole("cell").at(-1)).toHaveTextContent(displayedName);
  });

  it("filters pagination and resets the offset when another filter changes", () => {
    const onFiltersChange = vi.fn();
    render(<AuditLogList {...props} filters={{ kind: "user", offset: "50" }} limit={50} offset={50} total={101} onFiltersChange={onFiltersChange} />);

    fireEvent.click(screen.getByRole("button", { name: "次へ" }));
    expect(onFiltersChange).toHaveBeenLastCalledWith({ kind: "user", offset: "100" });
    fireEvent.click(screen.getByRole("button", { name: "前へ" }));
    expect(onFiltersChange).toHaveBeenLastCalledWith({ kind: "user" });
    fireEvent.change(screen.getByLabelText("対象"), { target: { value: "new-target" } });
    expect(onFiltersChange).toHaveBeenLastCalledWith({ kind: "user", target: "new-target" });
  });

  it("disables pagination at both ends and removes offset on the first page", () => {
    const onFiltersChange = vi.fn();
    const { rerender } = render(<AuditLogList {...props} filters={{ target: "x" }} limit={50} offset={0} total={50} onFiltersChange={onFiltersChange} />);

    expect(screen.getByRole("button", { name: "前へ" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "次へ" })).toBeDisabled();
    rerender(<AuditLogList {...props} filters={{ target: "x", offset: "50" }} limit={50} offset={50} total={51} onFiltersChange={onFiltersChange} />);
    fireEvent.click(screen.getByRole("button", { name: "前へ" }));
    expect(onFiltersChange).toHaveBeenCalledWith({ target: "x" });
  });
});
