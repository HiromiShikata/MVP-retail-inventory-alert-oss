import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import ImportPresentation from "./index";

const renderImport = (kind: string, mapping: Record<string, string>) => render(<ImportPresentation kind={kind} headers={["JAN", "店舗", "日付", "数量", "在庫数"]} mapping={mapping} onKind={() => undefined} onFile={() => undefined} onMapping={() => undefined} onRun={() => undefined} />);

afterEach(cleanup);

describe("import mapping validation", () => {
  it("pins the current sales and stock mapping controls", () => {
    renderImport("sales", { JAN: "JAN", 店舗: "店舗", 日付: "日付", 数量: "数量" });
    expect(screen.getByRole("combobox", { name: "数量" })).toBeVisible();
    cleanup();
    renderImport("stock", { JAN: "JAN", 店舗: "店舗", 在庫数: "在庫数" });
    expect(screen.getByRole("combobox", { name: "在庫数" })).toBeVisible();
  });

  it("enables sales import with its four required columns", () => {
    renderImport("sales", { JAN: "JAN", 店舗: "店舗", 日付: "日付", 数量: "数量" });
    expect(screen.getByRole("button", { name: "取り込む" })).not.toHaveProperty("disabled", true);
  });

  it("enables stock import without sales-only columns", () => {
    renderImport("stock", { JAN: "JAN", 店舗: "店舗", 在庫数: "在庫数" });
    expect(screen.getByRole("button", { name: "取り込む" })).not.toHaveProperty("disabled", true);
  });

  it("keeps sales import disabled when quantity is missing", () => {
    renderImport("sales", { JAN: "JAN", 店舗: "店舗", 日付: "日付" });
    expect(screen.getByRole("button", { name: "取り込む" })).toHaveProperty("disabled", true);
  });

  it("disables the import button while reading a complete mapping", () => {
    render(<ImportPresentation kind="sales" headers={["JAN", "店舗", "日付", "数量"]} mapping={{ JAN: "JAN", 店舗: "店舗", 日付: "日付", 数量: "数量" }} reading onKind={() => undefined} onFile={() => undefined} onMapping={() => undefined} onRun={() => undefined} />);
    expect(screen.getByRole("button", { name: "読み込み中" })).toBeDisabled();
  });

  it("offers stocktake and renders only its four required mapping fields", () => {
    renderImport("stocktake", { JAN: "JAN", 店舗: "店舗", 実在庫数: "実在庫数", 棚卸日: "棚卸日" });
    expect(screen.getByRole("option", { name: "棚卸（実在庫数）" })).toBeVisible();
    expect(screen.getByRole("combobox", { name: "実在庫数" })).toBeVisible();
    expect(screen.getByRole("combobox", { name: "棚卸日" })).toBeVisible();
    expect(screen.queryByRole("combobox", { name: "日付" })).toBeNull();
    expect(screen.queryByRole("combobox", { name: "数量" })).toBeNull();
    expect(screen.queryByRole("combobox", { name: "在庫数" })).toBeNull();
    expect(screen.getByRole("button", { name: "取り込む" })).not.toHaveProperty("disabled", true);
  });
});
