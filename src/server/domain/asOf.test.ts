import { describe, expect, it } from "vitest";
import { parseAsOf } from "./asOf";

describe("parseAsOf", () => {
  it.each([
    { value: null, expected: { ok: true, asOf: undefined } },
    { value: "", expected: { ok: true, asOf: undefined } },
    { value: "2026-12-01", expected: { ok: true, asOf: "2026-12-01" } },
    { value: "2026-02-30", expected: { ok: false } },
    { value: "2026/12/01", expected: { ok: false } },
    { value: "2026-1-1", expected: { ok: false } },
    { value: "text", expected: { ok: false } },
  ])("parses $value according to the calendar-date contract", ({ value, expected }) => {
    const result = parseAsOf(value);
    if (expected.ok) expect(result).toEqual(expected);
    else {
      expect(result.ok).toBe(false);
      expect((result as { message: string }).message).toEqual(expect.any(String));
    }
  });
});
