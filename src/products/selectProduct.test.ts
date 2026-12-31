import { describe, expect, it } from "vitest";
import type { Product } from "../domain/entities";
import { hashWithProductId, productIdFromHash, selectProduct } from "./selectProduct";

const productA: Product = { id: "P-A", name: "商品A", code: "C-A", jan: "4900000000001", department: "book", condition: "new", price: 100, stock: 10, storeId: "S-1", tradeTerm: "買切" };
const productB: Product = { id: "P-B", name: "商品B", code: "C-B", jan: "4900000000002", department: "book", condition: "new", price: 200, stock: 20, storeId: "S-1", tradeTerm: "買切" };
const productC: Product = { id: "P-C", name: "商品C", code: "C-C", jan: "4900000000003", department: "book", condition: "new", price: 300, stock: 30, storeId: "S-1", tradeTerm: "買切" };

describe("selectProduct", () => {
  it("returns the selected product or the first product", () => {
    const cases: { name: string; products: readonly Product[]; selectedProductId: string | null; expected: Product | undefined }[] = [
      { name: "selected product in a populated list", products: [productA, productB, productC], selectedProductId: productB.id, expected: productB },
      { name: "first product when no product is selected", products: [productA, productB, productC], selectedProductId: null, expected: productA },
      { name: "first product when the selected product is absent", products: [productA, productB, productC], selectedProductId: "P-MISSING", expected: productA },
      { name: "undefined for an empty list with an id", products: [], selectedProductId: "P-MISSING", expected: undefined },
      { name: "undefined for an empty list without an id", products: [], selectedProductId: null, expected: undefined },
      { name: "selected first product", products: [productA, productB], selectedProductId: productA.id, expected: productA },
    ];

    for (const testCase of cases) {
      expect(selectProduct(testCase.products, testCase.selectedProductId), testCase.name).toBe(testCase.expected);
    }
  });
});


describe("productIdFromHash", () => {
  it.each([
    { hash: "#/products", expected: null },
    { hash: "#/products?asOf=2025-06-30", expected: null },
    { hash: "#/products?product=other-toys", expected: "other-toys" },
    { hash: "#/products?asOf=2025-06-30&product=other-toys", expected: "other-toys" },
  ])("returns the product id in the URL for $hash", ({ hash, expected }) => {
    expect(productIdFromHash(hash)).toBe(expected);
  });
});

describe("hashWithProductId", () => {
  it.each([
    {
      hash: "#/products?asOf=2025-06-30",
      productId: "other-toys",
      expected: "#/products?asOf=2025-06-30&product=other-toys",
    },
    {
      hash: "#/products?asOf=2025-06-30&product=other-toys",
      productId: "game-soft",
      expected: "#/products?asOf=2025-06-30&product=game-soft",
    },
    { hash: "#/products", productId: "other-toys", expected: "#/products?product=other-toys" },
  ])("writes the product id into $hash", ({ hash, productId, expected }) => {
    expect(hashWithProductId(hash, productId)).toBe(expected);
  });
});
