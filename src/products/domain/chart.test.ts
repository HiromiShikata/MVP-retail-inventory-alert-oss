import { describe, expect, it } from "vitest";
import { chartPolyline, makeMonthlyChart } from "./chart";
import { products } from "../../domain/sampleData";
describe("product chart", () => {
  it("makes twelve points", () => expect(makeMonthlyChart(10)).toHaveLength(12));
  it("maps points to a polyline", () => expect(chartPolyline([{ x: 0, sales: 1, stock: 2 }, { x: 1, sales: 2, stock: 1 }], "sales", 100, 50)).toBe("0,25 100,0"));
  it("ends the stock line at the product stock", () => {
    for (const product of products.slice(0, 5)) expect(makeMonthlyChart(product.monthlySales ?? [], product.stock).at(-1)?.stock).toBe(product.stock);
  });
});
