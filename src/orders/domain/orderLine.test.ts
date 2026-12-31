import { describe, expect, it } from "vitest";
import { products } from "../../domain/sampleData";
import { lineQuantity, lineSubtotal } from "./orderLine";
import { orderTotal } from "./orderLine";

describe("order lines", () => {
  it("calculates order totals from line quantity and unit price", () => expect(orderTotal({ id: "O", storeId: "S", status: "提案", supplier: "X", createdAt: "2026-01-01", lines: [{ productId: "P", quantity: 2, unitPrice: 1500 }] })).toBe(3000));
  it.each([[10]] as const)("derives quantity from required stock", (expected) => expect(lineQuantity(products[0])).toBe(expected));
  it("calculates subtotal from derived quantity", () => expect(lineSubtotal(products[1])).toBe(products[1].price * lineQuantity(products[1])));
});
