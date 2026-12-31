import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { StockCountList } from "./StockCountList";

describe("StockCountList", () => {
  it("renders dated stock count differences with explicit signs", () => {
    render(<StockCountList stockCounts={[
      { storeId: "S-1", productId: "P-1", countedOn: "2026-12-25", bookQuantity: 3, countedQuantity: 2, difference: -1 },
      { storeId: "S-1", productId: "P-1", countedOn: "2026-12-24", bookQuantity: 4, countedQuantity: 6, difference: 2 },
      { storeId: "S-1", productId: "P-1", countedOn: "2026-12-23", bookQuantity: 5, countedQuantity: 5, difference: 0 },
    ]} />);
    expect(screen.getByText("棚卸差異")).toBeVisible();
    expect(screen.getByText("2026-12-25: 帳簿 3 個、実在庫 2 個、差異 -1 個")).toBeVisible();
    expect(screen.getByText("2026-12-24: 帳簿 4 個、実在庫 6 個、差異 +2 個")).toBeVisible();
    expect(screen.getByText("2026-12-23: 帳簿 5 個、実在庫 5 個、差異 0 個")).toBeVisible();
  });
});
