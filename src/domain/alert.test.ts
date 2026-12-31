import { describe, expect, it } from "vitest";
import { deriveAlertKinds, type AlertSnapshot } from "./alert";

type AlertCase = { name: string; snapshot: AlertSnapshot; expected: ReturnType<typeof deriveAlertKinds> };

const baseSnapshot: AlertSnapshot = {
  onHand: 10,
  dailySales: 1,
  leadTimeDays: 10,
  reorderPoint: 10,
  turnoverDays: 10,
  categoryBaselineTurnoverDays: 10,
  consignment: false,
  returnDeadline: null,
  asOfDate: "2026-01-01",
  isUsed: false,
  resalePrice: null,
  marketPrice: null
};

describe("deriveAlertKinds", () => {
  it("derives alert kinds at each boundary", () => {
    const cases: AlertCase[] = [
      { name: "shortage risk", snapshot: { ...baseSnapshot, onHand: 9, reorderPoint: 0 }, expected: ["shortage-risk"] },
      { name: "shortage boundary", snapshot: { ...baseSnapshot, onHand: 10 }, expected: [] },
      { name: "reorder point breach", snapshot: { ...baseSnapshot, onHand: 9, dailySales: 0 }, expected: ["reorder-point-breach"] },
      { name: "reorder point boundary", snapshot: { ...baseSnapshot, onHand: 10, dailySales: 0 }, expected: [] },
      { name: "stagnation", snapshot: { ...baseSnapshot, onHand: 0, dailySales: 0, reorderPoint: 0, turnoverDays: 11 }, expected: ["stagnation"] },
      { name: "stagnation boundary", snapshot: { ...baseSnapshot, onHand: 0, dailySales: 0, reorderPoint: 0, turnoverDays: 10 }, expected: [] },
      { name: "return deadline exact", snapshot: { ...baseSnapshot, consignment: true, returnDeadline: "2026-01-31" }, expected: ["return-deadline"] },
      { name: "return deadline outside", snapshot: { ...baseSnapshot, consignment: true, returnDeadline: "2026-02-01" }, expected: [] },
      { name: "non-consignment deadline", snapshot: { ...baseSnapshot, consignment: false, returnDeadline: "2026-01-31" }, expected: [] },
      { name: "missing deadline", snapshot: { ...baseSnapshot, consignment: true, returnDeadline: null }, expected: [] },
      { name: "price drift", snapshot: { ...baseSnapshot, isUsed: true, resalePrice: 119, marketPrice: 100, onHand: 10 }, expected: ["price-drift"] },
      { name: "price drift boundary", snapshot: { ...baseSnapshot, isUsed: true, resalePrice: 115, marketPrice: 100, onHand: 10 }, expected: [] },
      { name: "unused price drift", snapshot: { ...baseSnapshot, isUsed: false, resalePrice: 119, marketPrice: 100, onHand: 10 }, expected: [] },
      { name: "missing prices", snapshot: { ...baseSnapshot, isUsed: true, resalePrice: null, marketPrice: 100, onHand: 10 }, expected: [] },
      { name: "no conditions", snapshot: baseSnapshot, expected: [] }
    ];

    for (const testCase of cases) {
      expect(deriveAlertKinds(testCase.snapshot), testCase.name).toEqual(testCase.expected);
    }
  });
});
