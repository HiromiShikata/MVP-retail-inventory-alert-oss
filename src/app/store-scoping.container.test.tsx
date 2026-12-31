import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const products = [
  {
    id: "P-001", name: "S-001 商品", jan: "J-001", code: "C-001", department: "book", condition: "new",
    price: 100, leadTimeDays: 1, safetyStock: 1, targetStock: 3, stock: 8,
    stockByStore: [{ storeId: "S-001", onHand: 8, targetStock: 3 }], monthlySales: [1],
  },
  {
    id: "P-002", name: "S-002 商品", jan: "J-002", code: "C-002", department: "book", condition: "new",
    price: 200, leadTimeDays: 1, safetyStock: 1, targetStock: 3, stock: 9,
    stockByStore: [{ storeId: "S-002", onHand: 9, targetStock: 3 }], monthlySales: [2],
  },
];
const orders = [
  { id: "O-001", storeId: "S-001", status: "提案" as const, supplier: "S-001 仕入先", createdAt: "2026-12-18", lines: [] },
  { id: "O-002", storeId: "S-002", status: "提案" as const, supplier: "S-002 仕入先", createdAt: "2026-12-18", lines: [] },
];
const vouchers = [
  { id: "V-001", storeId: "S-001", supplier: "S-001 取引先", type: "請求書" as const, date: "2026-12-18", total: 100, status: "読取済み" as const, lines: [{ name: "商品", quantity: 1, unitPrice: 100 }] },
  { id: "V-002", storeId: "S-002", supplier: "S-002 取引先", type: "請求書" as const, date: "2026-12-18", total: 200, status: "読取済み" as const, lines: [{ name: "商品", quantity: 1, unitPrice: 200 }] },
];

vi.mock("../products/adapter/repository/useProducts", () => ({ useProducts: () => ({ rows: products, setRows: vi.fn() }) }));
vi.mock("../orders/adapter/repository/useOrders", () => ({ useOrders: () => ({ rows: orders, products, setRows: vi.fn() }) }));
vi.mock("../vouchers/adapter/repository/useVouchers", () => ({ useVouchers: () => ({ rows: vouchers, orders, stores: [], setRows: vi.fn() }) }));
vi.mock("../api/client", () => ({ api: { transitionOrder: vi.fn(), createVoucher: vi.fn(), uploadVoucherFile: vi.fn(), matchVoucher: vi.fn(), confirmVoucher: vi.fn(), me: vi.fn(() => Promise.resolve({ permissions: [] })), netTrend: vi.fn(() => Promise.resolve({ state: "noTerm" })), demandForecast: vi.fn(() => Promise.resolve({ trend: { state: "noTerm" }, forecast: { annualDaily: null, regularDaily: null, correction: { state: "noData" }, correctedDaily: null } })), updateNetTrendTerm: vi.fn(), amountOutlook: vi.fn(() => Promise.resolve([])), productAmountOutlook: vi.fn(() => Promise.resolve(null)) } }));

import Products from "../products";
import Orders from "../orders";
import Vouchers from "../vouchers";

describe("screen containers store scoping", () => {
  it("passes only stock rows for the selected store to Products", () => {
    render(<Products storeId="S-001" />);

    expect(screen.getAllByText("S-001 商品").length).toBeGreaterThan(0);
    expect(screen.queryByText("S-002 商品")).toBeNull();
  });

  it.each([
    ["Orders", Orders, "S-001 仕入先", "S-002 仕入先"],
    ["Vouchers", Vouchers, "S-001 取引先", "S-002 取引先"],
  ] as const)("renders only selected-store rows for %s and all rows for 全店", (_name, Screen, selectedText, otherText) => {
    const { unmount } = render(<Screen storeId="S-001" />);
    expect(screen.getAllByText(selectedText).length).toBeGreaterThan(0);
    expect(screen.queryByText(otherText)).toBeNull();
    unmount();

    render(<Screen />);
    expect(screen.getAllByText(selectedText).length).toBeGreaterThan(0);
    expect(screen.getAllByText(otherText).length).toBeGreaterThan(0);
  });
});
