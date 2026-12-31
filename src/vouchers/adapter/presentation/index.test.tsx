import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import VouchersPresentation from "./index";
const props = { rows: [{ id: "V", supplier: "仕入先", type: "請求書" as const, total: 300, status: "確認待ち" as const, date: "2026-12-18", lines: [{ name: "商品", quantity: 1, unitPrice: 300 }] }], orders: [], stores: [], selected: undefined, supplier: "", date: "", type: "請求書" as const, storeId: "", lines: [{ name: "", quantity: 0, unitPrice: 0 }], error: "", fileMessage: "", uploadedIds: new Set<string>(), onSelect: vi.fn(), onSupplier: vi.fn(), onDate: vi.fn(), onType: vi.fn(), onStore: vi.fn(), onLineChange: vi.fn(), onAddLine: vi.fn(), onRemoveLine: vi.fn(), onSubmit: vi.fn(), onMatch: vi.fn(), onUpload: vi.fn(), onConfirm: vi.fn() };
describe("voucher presentation", () => it("has headers, one file label, Japanese file control, grouped store/date fields, aligned totals and nowrap cells", () => {
  render(<VouchersPresentation {...props} />);
  expect(screen.getByRole("columnheader", { name: "日付" })).toBeTruthy();
  expect(screen.getAllByText("ファイル")).toHaveLength(1);
  expect(screen.getByLabelText("ファイルを選択")).toBeTruthy();
  expect(document.body.textContent).not.toMatch(/Choose File|No file chosen/);
  const date = screen.getByLabelText("日付"); const store = screen.getByLabelText("店舗");
  expect(date.closest("div")?.parentElement?.children).toContain(store.closest("label"));
  expect(screen.getByText(/小計/).parentElement?.className).toContain("grid");
  expect(screen.getByText(/合計/).className).toContain("text-right");
  expect(date.className).toMatch(/whitespace-nowrap/);
}));
it("does not wrap voucher date and amount cells", () => {
  render(<VouchersPresentation {...props} />);
  const row = screen.getAllByRole("button").find(button => button.textContent?.includes("2026-12-18"));
  expect(row?.children[0].className).toMatch(/whitespace-nowrap/);
  expect(row?.children[3].className).toMatch(/whitespace-nowrap/);
});
it("keeps store and date in separate form grid cells and keeps the type select on one line", () => {
  render(<VouchersPresentation {...props} />);
  const date = screen.getAllByLabelText("日付")[0];
  const store = screen.getAllByLabelText("店舗")[0];
  const type = screen.getAllByLabelText("種類")[0];
  const grid = date.closest(".grid");
  expect(grid).toBeTruthy();
  expect(date.closest("div")).not.toBe(store.closest("div"));
  expect(date.closest("div")?.parentElement).not.toBe(store.closest("div")?.parentElement);
  expect(type.className).toMatch(/whitespace-nowrap/);
  expect(type.parentElement?.className).toMatch(/whitespace-nowrap/);
});
it("uses one labelled control per registration grid cell and keeps subtotal beside its value", () => {
  render(<VouchersPresentation {...props} />);
  const formGrid = screen.getAllByLabelText("店舗")[0].closest(".grid");
  expect(formGrid).toBeTruthy();
  const formGridCells = Array.from(formGrid?.children ?? []);
  expect(formGridCells.every(cell => cell.tagName === "LABEL" || (cell.tagName === "DIV" && cell.querySelectorAll(":scope > label").length === 1))).toBe(true);
  for (const labelText of ["取引先", "日付", "店舗", "種類", "名前", "数量", "単価"]) {
    const control = screen.getByLabelText(labelText);
    const label = control.closest("label");
    const grid = formGrid?.contains(control) ? formGrid : control.closest(".grid");
    const cell = label?.parentElement === grid ? label : label?.parentElement?.tagName === "DIV" ? label.parentElement : label;
    expect(grid?.children).toContain(cell);
    expect(Array.from(grid?.children ?? []).filter(gridCell => gridCell.contains(control))).toHaveLength(1);
  }
  const lineGrid = screen.getByLabelText("名前").closest(".grid");
  expect(lineGrid?.children[3].className).toContain("grid");
  expect(lineGrid?.children[3].textContent).toContain("小計");
  expect(lineGrid?.children[4].tagName).toBe("BUTTON");
  expect(screen.getByLabelText("種類").parentElement?.querySelectorAll("select")).toHaveLength(1);
});
it("stacks voucher line item controls at the narrow base breakpoint", () => {
  render(<VouchersPresentation {...props} />);
  const nameControl = screen.getByLabelText("名前");
  const lineGrid = nameControl.closest(".grid");
  const nameCell = nameControl.closest("label");
  expect(lineGrid?.className).toMatch(/(?:^| )grid-cols-1(?: |$)/);
  expect(lineGrid?.className).toMatch(/(?:^| )(?:sm|md):grid-cols-/);
  expect(lineGrid?.className.includes("grid-cols-1") || nameCell?.className.includes("col-span-full")).toBe(true);
});
it("keeps the zero subtotal label and value in one vertically aligned row", () => {
  render(<VouchersPresentation {...props} lines={[{ name: "", quantity: 0, unitPrice: 0 }]} />);
  const label = screen.getByText("小計");
  const subtotalCell = label.parentElement;
  expect(subtotalCell?.className).toMatch(/(?:^| )(?:flex|grid)(?: |$)/);
  expect(subtotalCell?.className).toMatch(/(?:^| )items-center(?: |$)/);
  expect(subtotalCell?.contains(screen.getByText("¥0"))).toBe(true);
  expect(subtotalCell?.children).toHaveLength(2);
});
