import { describe, expect, it } from "vitest";
import { alertRows } from "./alertRows";
import type { InventoryAlert } from "../../domain/entities";

const alert = (id: string, kind: InventoryAlert["kind"], productId = "P-1", storeId = "S-1"): InventoryAlert => ({ id, kind, productId, storeId, status: "未対応" });

describe("alert rows", () => {
  it("returns one row per product and store using the most severe kind", () => {
    const rows = alertRows([alert("A-1", "reorder-point-breach"), alert("A-2", "shortage-risk")]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ productId: "P-1", storeId: "S-1", kind: "shortage-risk" });
  });

  it("keeps rows separate for different stores", () => {
    expect(alertRows([alert("A-1", "shortage-risk", "P-1", "S-1"), alert("A-2", "shortage-risk", "P-1", "S-2")])).toHaveLength(2);
  });
});
