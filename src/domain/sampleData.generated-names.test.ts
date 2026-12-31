import { describe, expect, it } from "vitest";
import { products } from "./sampleData";

describe("generated product names", () => {
  it("does not append an index number to any generated name", () => {
    expect(products.every((product) => !/ \d+$/.test(product.name))).toBe(true);
  });

  it("keeps generated product names unique", () => {
    expect(new Set(products.map((product) => product.name)).size).toBe(products.length);
  });
});
