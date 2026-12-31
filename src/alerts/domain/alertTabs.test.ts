import { describe, expect, it } from "vitest";
import {
  alertTabKinds,
  alertTabLabel,
  alertTabOfKind,
  alertTabs,
  countAlertsByTab,
  parseAlertTab,
} from "./alertTabs";

describe("alert tab helpers", () => {
  it("maps tab definitions, kinds, values, labels, and row counts", () => {
    const cases = [
      { name: "tab order", actual: () => alertTabs, expected: ["procurement", "inventory"] },
      { name: "procurement kinds", actual: () => alertTabKinds.procurement, expected: ["shortage-risk", "reorder-point-breach"] },
      { name: "inventory kinds", actual: () => alertTabKinds.inventory, expected: ["stagnation", "return-deadline", "price-drift"] },
      { name: "shortage-risk tab", actual: () => alertTabOfKind("shortage-risk"), expected: "procurement" },
      { name: "reorder-point-breach tab", actual: () => alertTabOfKind("reorder-point-breach"), expected: "procurement" },
      { name: "stagnation tab", actual: () => alertTabOfKind("stagnation"), expected: "inventory" },
      { name: "return-deadline tab", actual: () => alertTabOfKind("return-deadline"), expected: "inventory" },
      { name: "price-drift tab", actual: () => alertTabOfKind("price-drift"), expected: "inventory" },
      { name: "missing tab value", actual: () => parseAlertTab(null), expected: "procurement" },
      { name: "undefined tab value", actual: () => parseAlertTab(undefined), expected: "procurement" },
      { name: "unknown tab value", actual: () => parseAlertTab("other"), expected: "procurement" },
      { name: "inventory tab value", actual: () => parseAlertTab("inventory"), expected: "inventory" },
      { name: "procurement label", actual: () => alertTabLabel("procurement"), expected: "仕入れアラート" },
      { name: "inventory label", actual: () => alertTabLabel("inventory"), expected: "在庫アラート" },
      {
        name: "counts by tab",
        actual: () =>
          countAlertsByTab([
            { kind: "shortage-risk" },
            { kind: "shortage-risk" },
            { kind: "reorder-point-breach" },
            { kind: "stagnation" },
            { kind: "stagnation" },
            { kind: "return-deadline" },
            { kind: "price-drift" },
          ]),
        expected: { procurement: 3, inventory: 4 },
      },
    ] satisfies ReadonlyArray<{ name: string; actual: () => unknown; expected: unknown }>;

    for (const testCase of cases) {
      expect(testCase.actual(), testCase.name).toEqual(testCase.expected);
    }
  });

});
