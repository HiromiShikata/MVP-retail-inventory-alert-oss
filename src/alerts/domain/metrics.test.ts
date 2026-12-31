import { describe, expect, it } from "vitest";
import type { Product } from "../../domain/entities";
import { countByKind, filterAlerts, inventoryDaysByDepartment, inventoryDaysSummary, median } from "./metrics";
const product = (id: string, department: "book" | "stationery", stock: number, sales: number[]): Product => ({ id, name: id, code: id, jan: id, department, condition: "new", price: 1, stock, storeId: "S", tradeTerm: "買切", monthlySales: sales });
const twelveMonths = (total: number): number[] => [total, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
describe("alert metrics", () => {
  it.each([[[], 0], [[1], 1], [[1, 9, 3, 5], 4] as const])("median", (input, expected) => expect(median(input)).toBe(expected));
  it.each([
    [[product("a", "book", 30, twelveMonths(365)), product("b", "book", 60, twelveMonths(730)), product("c", "stationery", 90, twelveMonths(365))], { book: 30, stationery: 90 }, 60],
    [[product("a", "book", 10, twelveMonths(0))], {}, null],
  ] as const)("calculates exact department medians", (products, expectedDepartments, expectedValue) => {
    expect(inventoryDaysByDepartment([...products])).toEqual(expectedDepartments);
    expect(inventoryDaysSummary([...products])).toBe(expectedValue);
  });
  it("counts and filters", () => { const data = [{ id: "1", kind: "stagnation", productId: "p", storeId: "s", status: "未対応" }, { id: "2", kind: "stagnation", productId: "p", storeId: "s", status: "対応済み" }] as const; expect(countByKind([...data])).toEqual({ "shortage-risk": 0, "reorder-point-breach": 0, stagnation: 2, "return-deadline": 0, "price-drift": 0 }); expect(filterAlerts([...data], { status: "未対応" })).toHaveLength(1); });
});
