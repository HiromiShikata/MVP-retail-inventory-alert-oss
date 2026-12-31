import { describe, expect, it } from "vitest";
import { crossRatio, grossMarginRate, inventoryTurnoverRate, requiredOrderQuantity, sellThroughRate, stockDays } from "./inventory";

describe("stockDays", () => {
  it.each([
    [100, 10, 10],
    [5, 2, 2.5],
    [20, 0, null],
    [20, -2, null]
  ])("returns %s stock days for %s on hand and %s daily sales", (onHand, dailySales, expected) => {
    expect(stockDays(onHand, dailySales)).toBe(expected);
  });
});

describe("inventory ratios", () => {
  it.each([[ [10, 5], 5, 0.75 ], [[], 0, null]])("calculates sell-through", (sales, stock, expected) => expect(sellThroughRate(sales, stock)).toBe(expected));
  it.each([[100, 70, 0.3], [0, 10, null]])("calculates gross margin", (price, cost, expected) => expect(grossMarginRate(price, cost)).toBe(expected));
  it.each([[120, 30, 4], [120, 0, null]])("calculates inventory turnover", (sales, stock, expected) => expect(inventoryTurnoverRate(sales, stock)).toBe(expected));
  it("calculates cross ratio", () => expect(crossRatio(100, 70, 120, 30)).toBe(1.2));
});

describe("requiredOrderQuantity", () => {
  it.each([
    [100, 80, 10, 15, 0],
    [100, 40, 10, 15, 35],
    [100, 40, 20, 10, 30]
  ])("returns %s for target %s", (targetStock, onHand, inTransit, onOrder, expected) => {
    expect(requiredOrderQuantity(targetStock, onHand, inTransit, onOrder)).toBe(expected);
  });
});
