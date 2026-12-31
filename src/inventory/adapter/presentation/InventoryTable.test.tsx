import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { InventoryTable } from "./InventoryTable";
import type { InventoryRow } from "../../../api/client";

const row: InventoryRow = {
  storeId: "S-1",
  storeName: "テスト店舗",
  productId: "P-1",
  productName: "テスト商品",
  onHand: 4,
  onOrder: 2,
  effectiveStock: 6,
  unitCost: null,
  stockValueAmount: null,
  stockDays: 3.9,
};

describe("InventoryTable", () => {
  it("shows stock, order balance, effective stock and empty money cells without a cost", () => {
    render(<InventoryTable rows={[row]} />);
    const cells = screen.getAllByRole("cell");
    expect(cells.map((cell) => cell.textContent)).toEqual([
      "テスト店舗",
      "テスト商品",
      "4",
      "2",
      "6",
      "－",
      "－",
      "3 日",
    ]);
  });
});
