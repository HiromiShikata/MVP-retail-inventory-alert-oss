import { describe, expect, it } from "vitest";
import { unhandledBreakdown } from "./unhandledBreakdown";
import type { InventoryAlert } from "../../domain/entities";

describe("unhandled alert breakdown", () => {
  it("sums per-kind counts to the unhandled tile count", () => {
    const alerts: InventoryAlert[] = [
      { id: "A-1", kind: "shortage-risk", productId: "P-1", storeId: "S-1", status: "未対応" },
      { id: "A-2", kind: "stagnation", productId: "P-2", storeId: "S-1", status: "未対応" },
      { id: "A-3", kind: "price-drift", productId: "P-3", storeId: "S-1", status: "対応済み" },
    ];
    const result = unhandledBreakdown(alerts);
    expect(Object.values(result.byKind).reduce((sum, count) => sum + count, 0)).toBe(result.total);
  });
});
