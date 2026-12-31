import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import ImportPresentation, { validateImportMapping, type ImportPresentationProps } from "./index";

const noop = () => undefined;

const renderPresentation = (props: Partial<ImportPresentationProps>) =>
  render(
    <ImportPresentation
      kind="sales"
      importPurchaseEnabled
      headers={[]}
      mapping={{}}
      onKind={noop}
      onFile={noop}
      onMapping={noop}
      onRun={noop}
      {...props}
    />,
  );

afterEach(cleanup);

describe("import kind selector offers purchase", () => {
  it("offers 仕入れ with the purchase value next to the existing kinds", () => {
    renderPresentation({ kind: "sales" });
    const select = screen.getByRole("combobox", { name: "種別" });
    expect(screen.getByRole("option", { name: "仕入れ" })).toHaveProperty("value", "purchase");
    expect(screen.getByRole("option", { name: "売上" })).toHaveProperty("value", "sales");
    expect(select).toBeVisible();
  });
});

describe("import format guidance follows the selected kind", () => {
  it.each([
    { kind: "purchase", guidanceShown: true },
    { kind: "sales", guidanceShown: false },
    { kind: "stock", guidanceShown: false },
    { kind: "stocktake", guidanceShown: false },
  ])("for kind $kind guidance shown is $guidanceShown", ({ kind, guidanceShown }) => {
    renderPresentation({ kind });
    if (!guidanceShown) {
      expect(screen.queryByText("対応する形式（仕入れ）")).toBeNull();
      expect(screen.queryByText("スマレジ 仕入一覧（仕入）")).toBeNull();
      return;
    }
    expect(screen.getByText("対応する形式（仕入れ）")).toBeVisible();
    expect(screen.getByText("スマレジ 仕入一覧（仕入）")).toBeVisible();
    expect(screen.getByText("弥生販売 仕入伝票（52列）")).toBeVisible();
  });
});

describe("purchase kind needs no column mapping", () => {
  it("validates a purchase import without any mapping", () => {
    expect(validateImportMapping({}, "purchase")).toBe(true);
  });

  it("renders no column mapping selectors for purchase even when the file has headers", () => {
    renderPresentation({ kind: "purchase", headers: ["取引明細ID", "値引き後計"], canRun: true });
    expect(screen.queryByRole("combobox", { name: "JAN" })).toBeNull();
    expect(screen.queryByRole("combobox", { name: "日付" })).toBeNull();
    expect(screen.queryByRole("combobox", { name: "数量" })).toBeNull();
    expect(screen.getByRole("button", { name: "取り込む" })).not.toHaveProperty("disabled", true);
  });
});

describe("import result shows the rejection reason with its line", () => {
  it("renders the 却下 count and the line 1 reason for an undetermined format", () => {
    renderPresentation({
      kind: "purchase",
      result: { inserted: 0, duplicates: 0, rejected: [{ line: 1, reason: "形式を判別できません" }] },
    });
    expect(screen.getByText("却下: 1件")).toBeVisible();
    expect(screen.getByText("1行目: 形式を判別できません")).toBeVisible();
  });

  it("uses the destructive text token without changing the line reason font size", () => {
    renderPresentation({
      kind: "purchase",
      result: { inserted: 0, duplicates: 0, rejected: [{ line: 1, reason: "形式を判別できません" }] },
    });
    expect(screen.getByText("1行目: 形式を判別できません")).toHaveClass("text-destructive-text");
    expect(screen.getByText("1行目: 形式を判別できません")).not.toHaveClass("text-sm");
  });
});

describe("import result shows the duplicates count right after the rejected line when it is positive", () => {
  it("renders 重複: 24件 as the line after 却下", () => {
    renderPresentation({ kind: "sales", result: { inserted: 0, duplicates: 24, rejected: [] } });
    const rejectedLine = screen.getByText("却下: 0件");
    expect(screen.getByText("重複: 24件")).toBeVisible();
    expect(rejectedLine.nextElementSibling?.textContent).toBe("重複: 24件");
  });

  it("omits the 重複 line when no row was a duplicate", () => {
    renderPresentation({ kind: "purchase", result: { inserted: 0, duplicates: 0, rejected: [{ line: 1, reason: "形式を判別できません" }] } });
    expect(screen.getByText("却下: 1件")).toBeVisible();
    expect(screen.queryByText(/^重複:/)).toBeNull();
  });
});

describe("import purchase feature off keeps the screen as before", () => {
  it("offers no 仕入れ option, no duplicates line and no rejection reason line", () => {
    renderPresentation({
      kind: "sales",
      importPurchaseEnabled: false,
      fileName: "sales.csv",
      result: { inserted: 0, duplicates: 24, rejected: [{ line: 1, reason: "形式を判別できません" }] },
    });
    expect(screen.queryByRole("option", { name: "仕入れ" })).toBeNull();
    expect(screen.queryByText("sales.csv")).toBeNull();
    expect(screen.getByText("却下: 1件")).toBeVisible();
    expect(screen.queryByText("重複: 24件")).toBeNull();
    expect(screen.queryByText("1行目: 形式を判別できません")).toBeNull();
  });
});

describe("rejection reason lines are shown for the purchase kind only", () => {
  it("does not render a line-numbered reason for a sales import even when the feature is on", () => {
    renderPresentation({
      kind: "sales",
      importPurchaseEnabled: true,
      result: { inserted: 0, duplicates: 0, rejected: [{ line: 2, reason: "JANがありません" }] },
    });
    expect(screen.getByText("却下: 1件")).toBeVisible();
    expect(screen.queryByText("2行目: JANがありません")).toBeNull();
  });
});
