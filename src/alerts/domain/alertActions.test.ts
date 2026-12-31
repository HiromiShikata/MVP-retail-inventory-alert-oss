import { describe, expect, it } from "vitest";
import { changeProductPrice, validateProductPrice, createReturnRecord, createTransferProposal, markAlertsDone, markAlertsInProgress } from "./alertActions";
import type { InventoryAlert } from "../../domain/entities";

const alerts: InventoryAlert[] = [
  { id: "A-1", kind: "shortage-risk", productId: "P-1", storeId: "S-1", status: "未対応" },
  { id: "A-2", kind: "stagnation", productId: "P-2", storeId: "S-1", status: "対応済み" },
];

describe("alert actions", () => {
  it.each([[120, 120], [0, null], [1.5, null]] as const)("validates product price", (input, expected) => expect(validateProductPrice(input)).toBe(expected));
  it.each([[markAlertsDone, "対応済み"], [markAlertsInProgress, "対応中"]] as const)("updates selected alerts to %s", (action, status) => {
    expect(action(alerts, ["A-1"])).toEqual([{ ...alerts[0], status }, alerts[1]]);
  });
  it.each([["委託", true], ["買切", false], ["注文", false]] as const)("allows returns only for %s", (tradeTerm, allowed) => {
    const product = { id: "P-1", name: "商品", code: "C-1", jan: "J-1", department: "book" as const, condition: "new" as const, price: 100, stock: 1, storeId: "S-1", tradeTerm };
    expect(createReturnRecord(alerts[0], product, "R-1") !== null).toBe(allowed);
  });
  it("changes a positive integer price and creates a transfer proposal", () => {
    const product = { id: "P-1", name: "商品", code: "C-1", jan: "J-1", department: "book" as const, condition: "new" as const, price: 100, stock: 1, storeId: "S-1", tradeTerm: "委託" as const };
    expect(changeProductPrice([product], "P-1", 120)[0].price).toBe(120);
    expect(changeProductPrice([product], "P-1", 0)[0].price).toBe(100);
    expect(createTransferProposal(alerts[0], "S-2", 3, "T-1")).toEqual({ id: "T-1", alertId: "A-1", productId: "P-1", fromStoreId: "S-1", toStoreId: "S-2", quantity: 3 });
  });
});
