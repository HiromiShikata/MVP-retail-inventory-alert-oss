import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const { stores } = vi.hoisted(() => ({
  stores: [
    {
      id: "S-001",
      name: "対象店舗",
      departments: ["book"],
      departmentDetails: [{ key: "book", name: "本", newStockDays: 3, usedStockDays: 4 }],
      alerts: [
        { id: "A-001", name: "S-001 のアラート", storeId: "S-001" },
        { id: "A-002", name: "S-002 のアラート", storeId: "S-002" },
      ],
    },
    {
      id: "S-002",
      name: "別の対象店舗",
      departments: ["book"],
      departmentDetails: [{ key: "book", name: "本", newStockDays: 5, usedStockDays: null }],
      alerts: [{ id: "A-003", name: "S-002 のアラート", storeId: "S-002" }],
    },
  ],
}));

vi.mock("./adapter/repository/useStores", () => ({
  useStores: () => ({ rows: stores, setRows: vi.fn() }),
}));

import Stores from "./index";

describe("stores container", () => {
  it("shows only the selected store's alerts in the アラート tab", () => {
    render(<Stores storeId="S-001" />);

    fireEvent.click(screen.getByRole("button", { name: "アラート" }));

    expect(screen.getByText("S-001 のアラート")).toBeTruthy();
    expect(screen.queryByText("S-002 のアラート")).toBeNull();
  });

  it("puts the expanded store in the URL query parameter and restores it from the URL", () => {
    location.hash = "#/stores?store=S-002";
    render(<Stores />);
    expect(screen.getByText("S-002 のアラート")).toBeTruthy();
    expect(screen.queryByText("S-001 のアラート")).toBeNull();
    const row = screen.getByRole("button", { name: /^対象店舗/ });
    fireEvent.click(row);
    expect(location.hash).toContain("store=S-001");
  });
});
