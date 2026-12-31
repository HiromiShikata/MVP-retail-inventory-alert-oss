import { describe, expect, it } from "vitest";
import { products } from "../../domain/sampleData";
import { percentage, selectedAlertIds, sellThroughRate, toggleSelectedAlert, crossRate } from "./selection";

describe("alert selection and metrics", () => {
  it.each([
    [{ ids: "A-001,A-002" }, ["A-001", "A-002"]],
    [{}, []],
  ])("reads selected ids", (filters, expected) => expect(selectedAlertIds(filters)).toEqual(expected));
  it.each([[[], "A-001", ["A-001"]], [["A-001"], "A-001", []], [["A-001"], "A-002", ["A-001", "A-002"]]] as const)("toggles ids", (ids, id, expected) => expect(toggleSelectedAlert(ids, id)).toEqual(expected));
  it("derives percentages from products", () => { const withCost = products.map((product) => ({ ...product, unitCost: product.price / 2 })); expect(sellThroughRate(products)).toBeGreaterThan(0); expect(crossRate(withCost)).toBeGreaterThan(0); expect(percentage(sellThroughRate(products))).toBe("51%"); });
});
