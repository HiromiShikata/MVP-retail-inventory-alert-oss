import { describe, expect, it } from "vitest";
import { canChangePrice } from "./pricing";

describe("canChangePrice", () => {
  it("applies the department, condition, and seller rules", () => {
    const cases = [
      { department: "trading-card", condition: "used", sellerIsSampleWholesaleA: true, expected: true },
      { department: "game", condition: "used", sellerIsSampleWholesaleA: true, expected: true },
      { department: "hobby", condition: "new", sellerIsSampleWholesaleA: true, expected: true },
      { department: "book", condition: "used", sellerIsSampleWholesaleA: true, expected: false },
      { department: "magazine", condition: "used", sellerIsSampleWholesaleA: true, expected: false },
      { department: "cd", condition: "used", sellerIsSampleWholesaleA: true, expected: false },
      { department: "trading-card", condition: "new", sellerIsSampleWholesaleA: true, expected: false },
      { department: "game", condition: "used", sellerIsSampleWholesaleA: false, expected: false },
      { department: "stationery", condition: "used", sellerIsSampleWholesaleA: true, expected: false },
      { department: "goods", condition: "used", sellerIsSampleWholesaleA: true, expected: false }
    ] as const;

    for (const testCase of cases) {
      expect(canChangePrice(testCase), `${testCase.department} ${testCase.condition}`).toBe(testCase.expected);
    }
  });
});
