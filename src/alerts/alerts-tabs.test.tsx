import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { useAlerts } = vi.hoisted(() => {
  const rows = [
    { id: "shortage-1", kind: "shortage-risk" as const, productId: "product-shortage-1", storeId: "store-1", status: "未対応" as const, createdAt: "2026-12-18" },
    { id: "shortage-2", kind: "shortage-risk" as const, productId: "product-shortage-2", storeId: "store-1", status: "未対応" as const, createdAt: "2026-12-18" },
    { id: "shortage-3", kind: "shortage-risk" as const, productId: "product-shortage-3", storeId: "store-1", status: "未対応" as const, createdAt: "2026-12-18" },
    { id: "reorder-1", kind: "reorder-point-breach" as const, productId: "product-reorder-1", storeId: "store-1", status: "未対応" as const, createdAt: "2026-12-18" },
    { id: "reorder-2", kind: "reorder-point-breach" as const, productId: "product-reorder-2", storeId: "store-1", status: "未対応" as const, createdAt: "2026-12-18" },
    { id: "stagnation-1", kind: "stagnation" as const, productId: "product-stagnation-1", storeId: "store-1", status: "未対応" as const, createdAt: "2026-12-18" },
    { id: "stagnation-2", kind: "stagnation" as const, productId: "product-stagnation-2", storeId: "store-1", status: "未対応" as const, createdAt: "2026-12-18" },
    { id: "stagnation-3", kind: "stagnation" as const, productId: "product-stagnation-3", storeId: "store-1", status: "未対応" as const, createdAt: "2026-12-18" },
    { id: "stagnation-4", kind: "stagnation" as const, productId: "product-stagnation-4", storeId: "store-1", status: "未対応" as const, createdAt: "2026-12-18" },
    { id: "return-1", kind: "return-deadline" as const, productId: "product-return-1", storeId: "store-1", status: "未対応" as const, createdAt: "2026-12-18" },
    { id: "price-1", kind: "price-drift" as const, productId: "product-price-1", storeId: "store-1", status: "未対応" as const, createdAt: "2026-12-18" },
    { id: "price-2", kind: "price-drift" as const, productId: "product-price-2", storeId: "store-1", status: "未対応" as const, createdAt: "2026-12-18" },
  ];
  const products = rows.map((row) => ({ id: row.productId, name: row.productId, code: row.id, jan: row.id, department: "本", condition: "new", price: 100, leadTimeDays: 1, safetyStock: 1, targetStock: 2 }));
  const otherStoreRow = { id: "other-store", kind: "shortage-risk" as const, productId: "product-other-store", storeId: "store-2", status: "未対応" as const, createdAt: "2026-12-18" };
  return {
    useAlerts: vi.fn((storeId = "") => ({ rows: storeId ? [...rows, otherStoreRow] : rows, products, stores: [], summary: { sellThroughRate: null, crossRatio: null, productsWithoutCostCount: 0 }, setRows: vi.fn(), setProducts: vi.fn() })),
  };
});

vi.mock("./adapter/repository/useAlerts", () => ({ useAlerts }));
vi.mock("../api/client", () => ({ api: { updateAlert: vi.fn(), createOrderFromAlert: vi.fn(), updateProductPrice: vi.fn() } }));

import Alerts from "./index";

describe("alert tabs", () => {
  beforeEach(() => {
    window.history.replaceState({}, "", "/#/alerts");
  });

  it("defaults to procurement, shows its counts and filters its kinds", () => {
    render(<Alerts />);

    const tabs = screen.getAllByRole("tab");
    expect(tabs).toHaveLength(2);
    expect(tabs.map((tab) => tab.textContent)).toEqual(["仕入れアラート5", "在庫アラート7"]);
    expect(screen.getByRole("tab", { name: /仕入れアラート.*5/ })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: /在庫アラート.*7/ })).toHaveAttribute("aria-selected", "false");
    expect(window.location.hash).toContain("tab=procurement");
    expect(screen.getByRole("button", { name: "欠品の恐れ 3" })).toBeVisible();
    expect(screen.getByRole("button", { name: "発注点割れ 2" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "滞留 4" })).toBeNull();
    expect(screen.queryByText("product-stagnation-1")).toBeNull();
    expect(screen.getByText("product-shortage-1")).toBeVisible();

    fireEvent.click(screen.getByRole("button", { name: "発注点割れ 2" }));
    expect(screen.getByText("product-reorder-1")).toBeVisible();
    expect(screen.queryByText("product-shortage-1")).toBeNull();
    expect(window.location.hash).toContain("kind=reorder-point-breach");
  });

  it("opens inventory from the URL, keeps its counts and filters its kinds", () => {
    window.history.replaceState({}, "", "/#/alerts?tab=inventory");
    render(<Alerts />);

    expect(screen.getByRole("tab", { name: /在庫アラート.*7/ })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: /仕入れアラート.*5/ })).toHaveAttribute("aria-selected", "false");
    expect(window.location.hash).toContain("tab=inventory");
    expect(screen.getByRole("button", { name: "滞留 4" })).toBeVisible();
    expect(screen.getByRole("button", { name: "返品期限 1" })).toBeVisible();
    expect(screen.getByRole("button", { name: "相場ずれ 2" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "欠品の恐れ 3" })).toBeNull();
    expect(screen.getByText("product-stagnation-1")).toBeVisible();
    expect(screen.queryByText("product-shortage-1")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "相場ずれ 2" }));
    expect(screen.getByText("product-price-1")).toBeVisible();
    expect(screen.queryByText("product-stagnation-1")).toBeNull();
    expect(window.location.hash).toContain("kind=price-drift");
  });

  it("falls back to procurement and excludes rows from another store", () => {
    window.history.replaceState({}, "", "/#/alerts?tab=unknown");
    render(<Alerts storeId="store-1" />);

    expect(screen.getByRole("tab", { name: /仕入れアラート.*5/ })).toHaveAttribute("aria-selected", "true");
    expect(screen.queryByText("product-other-store")).toBeNull();
    const procurementRows = screen.getAllByRole("button").filter((button) => within(button).queryByText(/product-(shortage|reorder)-/));
    expect(procurementRows).toHaveLength(5);
  });

  it("preserves the store scope while mounting and switching alert tabs", () => {
    window.history.replaceState({}, "", "/#/alerts?store=S-001");
    render(<Alerts storeId="store-1" />);

    expect(window.location.hash).toContain("store=S-001");
    fireEvent.click(screen.getByRole("tab", { name: /在庫アラート.*7/ }));
    expect(window.location.hash).toContain("store=S-001");
    expect(window.location.hash).toContain("tab=inventory");
  });

  it("clears a kind filter when switching from inventory to procurement", () => {
    window.history.replaceState({}, "", "/#/alerts?tab=inventory");
    render(<Alerts />);

    fireEvent.click(screen.getByRole("button", { name: "滞留 4" }));
    fireEvent.click(screen.getByRole("tab", { name: /仕入れアラート.*5/ }));

    expect(screen.getByText("product-shortage-1")).toBeVisible();
    expect(screen.getByText("product-reorder-1")).toBeVisible();
    expect(window.location.hash).not.toContain("kind=");
    expect(screen.queryByText("product-stagnation-1")).toBeNull();
    expect(screen.queryByRole("button", { name: "滞留 4" })).toBeNull();
  });

  it("clears a kind filter when switching from procurement to inventory", () => {
    window.history.replaceState({}, "", "/#/alerts?tab=procurement");
    render(<Alerts />);

    fireEvent.click(screen.getByRole("button", { name: "欠品の恐れ 3" }));
    fireEvent.click(screen.getByRole("tab", { name: /在庫アラート.*7/ }));

    expect(window.location.hash).not.toContain("kind=");
    expect(screen.queryByText("product-shortage-1")).toBeNull();
    expect(screen.queryByRole("button", { name: "欠品の恐れ 3" })).toBeNull();
    expect(screen.getByText("product-stagnation-1")).toBeVisible();
  });
});
