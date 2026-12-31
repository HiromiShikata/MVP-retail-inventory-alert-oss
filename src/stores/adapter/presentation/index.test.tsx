import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import StoresPresentation from "./index";
const store = { id: "S", name: "店舗", departments: ["book"], departmentDetails: [{ key: "book", name: "本", newStockDays: 3, usedStockDays: 4 }], alerts: [{ id: "A", name: "この店舗のアラート" }] };
describe("store detail tabs", () => it("switches content, lists only this store alerts, and omits 店舗名 line", () => {
  render(<StoresPresentation rows={[store]} selected={store} onSelect={vi.fn()} />);
  expect(screen.queryByText(/店舗名:/)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "アラート" }));
  expect(screen.getByText("この店舗のアラート")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "通知" })).toBeNull();
  expect(screen.queryByRole("spinbutton")).toBeNull();
}));
describe("store detail default tab", () => it("opens on 在庫 with its content, and has no 通知 tab", () => {
  render(<StoresPresentation rows={[store]} selected={store} onSelect={vi.fn()} />);
  expect(screen.getByRole("button", { name: "在庫" })).toBeTruthy();
  expect(screen.getByText("本")).toBeTruthy();
  expect(screen.queryByRole("button", { name: "通知" })).toBeNull();
}));

describe("store row expansion", () => {
  it("keeps rows collapsed initially and opens the clicked row's breakdown and alerts below it", () => {
    const firstStore = { ...store, id: "S-001", name: "先頭店舗", alerts: [{ id: "A-001", name: "先頭のアラート" }] };
    const secondStore = { ...store, id: "S-002", name: "選択店舗", departmentDetails: [{ key: "book", name: "本", newStockDays: 48, usedStockDays: null }], alerts: [{ id: "A-002", name: "選択店舗のアラート" }] };
    render(<StoresPresentation rows={[firstStore, secondStore]} selected={undefined} onSelect={vi.fn()} />);

    expect(screen.queryByText("選択店舗のアラート")).toBeNull();
    const row = screen.getByRole("button", { name: /選択店舗/ });
    fireEvent.click(row);

    expect(screen.getByText("本")).toBeTruthy();
    expect(screen.getByText("新品 48日 / 中古 －")).toBeTruthy();
    expect(screen.getByText("選択店舗のアラート")).toBeTruthy();
    expect(row.nextElementSibling?.textContent).toContain("選択店舗");
  });

  it("collapses an expanded row when it is clicked again", () => {
    render(<StoresPresentation rows={[store]} selected={undefined} onSelect={vi.fn()} />);
    const row = screen.getByRole("button", { name: /店舗/ });
    fireEvent.click(row);
    expect(screen.getByText("この店舗のアラート")).toBeTruthy();
    fireEvent.click(row);
    expect(screen.queryByText("この店舗のアラート")).toBeNull();
  });
});

it("labels the store stock column as sell-out days and renders a dash for missing used stock days", () => {
  const row = { ...store, stockDaysMedian: 48, departmentDetails: [{ key: "book", name: "本", newStockDays: 48, usedStockDays: null }] };
  render(<StoresPresentation rows={[row]} selected={undefined} onSelect={vi.fn()} />);
  expect(screen.getByText("売り切れまで")).toBeTruthy();
  expect(screen.getByText("48日")).toBeTruthy();
  expect(screen.getByRole("button", { name: /店舗/ }).textContent).toContain("48日");
});
