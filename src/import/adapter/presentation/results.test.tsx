import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import ImportPresentation from "./index";

const mapping = { JAN: "JAN", 店舗: "店舗", 日付: "日付", 数量: "数量", 在庫数: "在庫数" };
const handlers = { onKind: () => undefined, onFile: () => undefined, onMapping: () => undefined, onRun: () => undefined };

afterEach(cleanup);

describe("import result rejections", () => {
  it.each(["sales", "stock", "stocktake"])("lists each rejected line with its reason for kind %s", (kind) => {
    render(
      <ImportPresentation
        {...handlers}
        kind={kind}
        headers={["JAN", "店舗", "日付", "数量", "在庫数"]}
        mapping={mapping}
        result={{ inserted: 1, duplicates: 0, rejected: [{ line: 3, reason: "日付が実在しません" }] }}
      />,
    );
    expect(screen.getByText("却下: 1件")).toBeTruthy();
    expect(screen.getByText("3行目: 日付が実在しません")).toBeTruthy();
  });
});

describe("import date note for stock", () => {
  it("says a stock file without a date column is registered as of the day it is imported", () => {
    render(<ImportPresentation {...handlers} kind="stock" headers={["JAN", "店舗", "在庫数"]} mapping={{ JAN: "JAN", 店舗: "店舗", 在庫数: "在庫数" }} />);
    expect(screen.getByText("日付を選ばないときは、取り込んだ日の在庫として登録します")).toBeTruthy();
  });

  it("does not show the note once a date column is chosen", () => {
    render(<ImportPresentation {...handlers} kind="stock" headers={["JAN", "店舗", "日付", "在庫数"]} mapping={{ JAN: "JAN", 店舗: "店舗", 日付: "日付", 在庫数: "在庫数" }} />);
    expect(screen.queryByText("日付を選ばないときは、取り込んだ日の在庫として登録します")).toBeNull();
  });
});

describe("import running and failure states", () => {
  it("shows the running label and disables the button while an import is running", () => {
    render(<ImportPresentation {...handlers} kind="sales" headers={["JAN", "店舗", "日付", "数量"]} mapping={{ JAN: "JAN", 店舗: "店舗", 日付: "日付", 数量: "数量" }} running />);
    expect(screen.getByRole("button", { name: "取り込み中" })).toBeDisabled();
  });

  it("shows that the import failed", () => {
    render(<ImportPresentation {...handlers} kind="sales" headers={["JAN", "店舗", "日付", "数量"]} mapping={{ JAN: "JAN", 店舗: "店舗", 日付: "日付", 数量: "数量" }} failed />);
    expect(screen.getByText("取り込みに失敗しました")).toBeTruthy();
  });
});
