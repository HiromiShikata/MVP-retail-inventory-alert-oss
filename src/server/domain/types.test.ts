import { describe, expect, it } from "vitest";
import { requiredQuantity } from "./types";

describe("requiredQuantity", () => {
  it.each([
    { name: "rounds a fractional requirement up", target: 27.06, onHand: 4, inTransit: 0, onOrder: 1, expected: 23 },
    { name: "keeps an exact integer requirement", target: 30, onHand: 4, inTransit: 5, onOrder: 1, expected: 20 },
    { name: "rounds floating-point error before ceiling", target: 0.4, onHand: 0, inTransit: 0.1, onOrder: 0.3, expected: 0 },
    { name: "returns zero for a negative requirement", target: 10, onHand: 4, inTransit: 4, onOrder: 3, expected: 0 },
    { name: "rounds a requirement between zero and one up to one", target: 10.5, onHand: 10, inTransit: 0, onOrder: 0, expected: 1 },
    { name: "returns zero for a zero requirement", target: 10, onHand: 4, inTransit: 3, onOrder: 3, expected: 0 },
    { name: "keeps an integer requirement", target: 16, onHand: 0, inTransit: 0, onOrder: 0, expected: 16 },
    { name: "rounds a tiny shortfall below the precision threshold down", target: 16.0000001, onHand: 0, inTransit: 0, onOrder: 0, expected: 16 },
    { name: "rounds a shortfall above the precision threshold up", target: 16.000001, onHand: 0, inTransit: 0, onOrder: 0, expected: 17 },
    { name: "returns zero when inventory meets the requirement", target: 13, onHand: 13, inTransit: 0, onOrder: 0, expected: 0 },
    { name: "returns zero when inventory exceeds the requirement", target: 10, onHand: 13, inTransit: 0, onOrder: 0, expected: 0 },
  ])("$name", ({ target, onHand, inTransit, onOrder, expected }) => {
    expect(requiredQuantity(target, onHand, inTransit, onOrder)).toBe(expected);
  });
});
