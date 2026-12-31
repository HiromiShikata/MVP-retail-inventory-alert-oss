import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AlertKindBadge, alertKindMeta, AlertsPresentation } from "./adapter/presentation";

const props = { products: [{ id: "P-1", name: "商品", jan: "J", code: "C", department: "book", condition: "new", price: 100, leadTimeDays: 1, safetyStock: 1, targetStock: 2 }], stores: [{ id: "S-1", name: "店舗", departments: [] }], summary: { sellThroughRate: null, crossRatio: null, productsWithoutCostCount: 0 }, onSelect: vi.fn(), onUpdate: vi.fn(), onCreateOrder: vi.fn(), onSavePrice: vi.fn(), orderMessage: "", priceMessage: "" };
describe("alerts presentation defects", () => {
  it("writes the selected kind to the URL query and filters rows, including on initial load", () => {
    const rows = [
      { id: "price", kind: "price-drift" as const, productId: "P-1", storeId: "S-1", status: "未対応" as const, stockDays: 1, createdAt: "2026-12-18" },
      { id: "stale", kind: "stagnation" as const, productId: "P-1", storeId: "S-1", status: "未対応" as const, stockDays: 2, createdAt: "2026-12-18" }
    ];
    window.history.replaceState({}, "", "/#/alerts");
    const view = render(<AlertsPresentation {...props} rows={rows} />);
    fireEvent.click(screen.getByRole("button", { name: "相場ずれ 1" }));
    const clickedUrl = new URL(window.location.href);
    expect(screen.getByText("相場ずれ")).toBeTruthy();
    expect(screen.queryByText("滞留")).toBeNull();
    view.unmount();
    window.history.replaceState({}, "", "/#/alerts");
    expect(clickedUrl.searchParams.get("kind")).toBe("price-drift");
    window.history.replaceState({}, "", "/#/alerts?kind=stagnation");
    const initialView = render(<AlertsPresentation {...props} rows={rows} />);
    expect(screen.getByText("滞留")).toBeTruthy();
    expect(screen.queryByText("相場ずれ")).toBeNull();
    initialView.unmount();
    window.history.replaceState({}, "", "/#/alerts");
  });
  it("renders headers, deadline wording, unhandled severity order, muted handled marker, counts, an untouched URL and conditional price input", () => {
    const rows = [
      { id: "handled", kind: "stagnation" as const, productId: "P-1", storeId: "S-1", status: "対応済み" as const, stockDays: 3, createdAt: "2026-12-18" },
      { id: "return", kind: "return-deadline" as const, productId: "P-1", storeId: "S-1", status: "未対応" as const, stockDays: 0, createdAt: "2026-12-18" },
      { id: "shortage", kind: "shortage-risk" as const, productId: "P-1", storeId: "S-1", status: "未対応" as const, stockDays: 2, createdAt: "2026-12-18" }
    ];
    render(<AlertsPresentation {...props} rows={rows} selected={rows[1]} />);
    const returnRow = screen.getAllByText("返品期限").map((element) => element.closest("button")).find(Boolean);
    expect(returnRow?.textContent).toContain("期限まで 0日");
    expect(screen.getByRole("columnheader", { name: /在庫日数/ })).toBeTruthy();
    expect(screen.getByRole("columnheader", { name: /返品期限/ })).toBeTruthy();
    const buttons = screen.getAllByRole("button");
    expect(buttons.findIndex((button) => button.textContent?.includes("欠品の恐れ"))).toBeLessThan(buttons.findIndex((button) => button.textContent?.includes("滞留")));
    expect(screen.getByText("対応済み").className).toContain("text-muted");
    expect(screen.getByRole("button", { name: /滞留.*1/ })).toBeTruthy();
    expect(location.hash).not.toContain("kind=");
    expect(screen.queryByLabelText("新しい売価")).toBeNull();
  });
  it("uses the approved badge colours and keeps handled badges borderless", () => {
    render(<><AlertKindBadge kind="stagnation" /><AlertKindBadge kind="return-deadline" /><AlertKindBadge kind="stagnation" handled /></>);
    expect(alertKindMeta.stagnation).toMatchObject({ borderToken: "badge-muted-border", foregroundToken: "badge-muted-foreground", iconToken: "badge-muted-icon" });
    expect(alertKindMeta["return-deadline"]).toMatchObject({ borderToken: "badge-muted-border", foregroundToken: "badge-muted-foreground", iconToken: "badge-muted-icon" });
    expect(alertKindMeta.stagnation).toMatchObject({ handledBorderToken: null });
    const badges = screen.getAllByText("滞留");
    expect(badges[0].classList).toContain("border-badge-muted-border");
    expect(badges[0].classList).toContain("text-badge-muted-foreground");
    expect(badges[0].querySelector("svg")?.classList).toContain("text-badge-muted-icon");
    expect(badges[1].classList).not.toContain("border");
  });
  it("does not leave the muted kind badges on the default border class", () => {
    render(<><AlertKindBadge kind="stagnation" /><AlertKindBadge kind="return-deadline" /></>);
    for (const label of ["滞留", "返品期限"]) {
      const badge = screen.getByText(label);
      expect(badge.classList).toContain("border-badge-muted-border");
      expect(badge.classList).not.toContain("border");
      expect(badge.classList).toContain("text-badge-muted-foreground");
      expect(badge.querySelector("svg")?.classList).toContain("text-badge-muted-icon");
    }
  });
  it("renders presentation kind badges with the muted border and text/icon token classes", () => {
    const rows = [
      { id: "return", kind: "return-deadline" as const, productId: "P-1", storeId: "S-1", status: "未対応" as const, stockDays: 0, createdAt: "2026-12-18" },
      { id: "stale", kind: "stagnation" as const, productId: "P-1", storeId: "S-1", status: "未対応" as const, stockDays: 2, createdAt: "2026-12-18" }
    ];
    render(<AlertsPresentation {...props} rows={rows} />);
    for (const [label, rowId] of [["返品期限", "return"], ["滞留", "stale"]] as const) {
      const row = screen.getAllByRole("button").find(button => button.textContent?.includes(rowId === "return" ? "期限まで 0日" : "2日"))!;
      const badge = within(row).getByText(label);
      expect(badge.classList).toContain("border-badge-muted-border");
      expect(badge.classList).not.toContain("border-border");
      expect(badge.classList).not.toContain("border-input");
      expect([...badge.classList].filter(className => /^border-(?!badge-muted-border|\[1px\])/.test(className))).toEqual([]);
      expect(badge.classList).toContain("text-badge-muted-foreground");
      expect(badge.querySelector("svg")?.classList).toContain("text-badge-muted-icon");
    }
  });
  it("renders handled alert rows with the opacity-60 muted row class", () => {
    const rows = [{ id: "handled", kind: "stagnation" as const, productId: "P-1", storeId: "S-1", status: "対応済み" as const, stockDays: 3, createdAt: "2026-12-18" }];
    render(<AlertsPresentation {...props} rows={rows} />);
    expect(screen.getByRole("button", { name: /対応済み/ }).className).toContain("opacity-60");
  });
  it("leaves the URL alone on mount and unmount so navigating to another screen is not undone", () => {
    const rows = [{ id: "r", kind: "stagnation" as const, productId: "P-1", storeId: "S-1", status: "未対応" as const, stockDays: 3, createdAt: "2026-12-18" }];
    window.history.replaceState({}, "", "/#/alerts");
    const view = render(<AlertsPresentation {...props} rows={rows} selected={rows[0]} />);
    window.location.hash = "#/products";
    view.unmount();
    expect(location.hash).toBe("#/products");
    window.history.replaceState({}, "", "/#/alerts");
  });
  it("follows the kind in the URL when the hash changes without remounting", () => {
    const rows = [
      { ...{ productId: "P-1", storeId: "S-1", stockDays: 1, createdAt: "2026-12-18" }, id: "price", kind: "price-drift" as const, status: "未対応" as const },
      { ...{ productId: "P-1", storeId: "S-1", stockDays: 2, createdAt: "2026-12-18" }, id: "stale", kind: "stagnation" as const, status: "未対応" as const }
    ];
    window.history.replaceState({}, "", "/#/alerts?kind=price-drift");
    const view = render(<AlertsPresentation {...props} rows={rows} />);
    expect(screen.queryByText("滞留")).toBeNull();
    act(() => {
      window.history.replaceState({}, "", "/#/alerts?kind=stagnation");
      window.dispatchEvent(new HashChangeEvent("hashchange"));
    });
    expect(screen.getByText("滞留")).toBeTruthy();
    expect(screen.queryByText("相場ずれ")).toBeNull();
    view.unmount();
    window.history.replaceState({}, "", "/#/alerts");
  });
});

describe("alerts cost note", () => {
  it("states how many products are left out of the amounts, as the dashboard does", () => {
    render(<AlertsPresentation {...props} rows={[]} summary={{ sellThroughRate: null, crossRatio: null, productsWithoutCostCount: 48 }} />);
    expect(screen.getByText("原価の無い品目 48 件は金額に含めていません")).toBeTruthy();
  });
});
