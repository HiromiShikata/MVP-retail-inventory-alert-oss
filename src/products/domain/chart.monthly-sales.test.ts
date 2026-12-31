import { describe, expect, it } from "vitest";
import { makeMonthlyChart } from "./chart";

describe("monthly product chart", () => {
  it("uses monthly sales for the sales series", () => {
    const monthlySales = [3, 5, 8, 13, 21, 34, 55, 89, 144, 233, 377, 610];
    expect(makeMonthlyChart(monthlySales, 40).map((point) => point.sales)).toEqual(monthlySales);
  });
});
