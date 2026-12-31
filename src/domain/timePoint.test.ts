import { describe, expect, it } from "vitest";
import {
  monthEndOf,
  shiftPeriod,
  timePointFromParam,
  timePointOptions,
} from "./timePoint";

describe("time point", () => {
  it.each([
    { period: "2025-06", expected: "2025-06-30" },
    { period: "2024-02", expected: "2024-02-29" },
    { period: "2025-02", expected: "2025-02-28" },
  ])("monthEndOf($period) is $expected", ({ period, expected }) => {
    expect(monthEndOf(period)).toBe(expected);
  });

  it.each([
    { period: "2025-01", months: -1, expected: "2024-12" },
    { period: "2025-12", months: 1, expected: "2026-01" },
  ])(
    "shiftPeriod($period, $months) is $expected",
    ({ period, months, expected }) => {
      expect(shiftPeriod(period, months)).toBe(expected);
    },
  );

  it("lists month ends from the latest to the earliest period", () => {
    expect(timePointOptions("2025-11", "2026-01")).toEqual([
      "2026-01-31",
      "2025-12-31",
      "2025-11-30",
    ]);
  });

  it.each([
    { value: undefined, expected: null },
    { value: "", expected: null },
    { value: "2025-06-30", expected: "2025-06-30" },
    { value: "2025-6-3", expected: null },
  ])("timePointFromParam($value) is $expected", ({ value, expected }) => {
    expect(timePointFromParam(value)).toBe(expected);
  });
});
