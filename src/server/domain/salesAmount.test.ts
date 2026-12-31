import { describe, expect, it } from "vitest";
import { createSalesAmountRecord, parseSalesPeriod } from "./salesAmount";

describe("parseSalesPeriod", () => {
  it.each([
    {
      name: "accepts the first month of 2015",
      value: "2015-01",
      expected: { ok: true, period: "2015-01" },
    },
    {
      name: "accepts a future month",
      value: "2026-10",
      expected: { ok: true, period: "2026-10" },
    },
    { name: "rejects month 13", value: "2026-13", expected: false },
    { name: "rejects month 00", value: "2026-00", expected: false },
    { name: "rejects a one-digit month", value: "2026-1", expected: false },
    { name: "rejects slash notation", value: "2026/01", expected: false },
    { name: "rejects an empty value", value: "", expected: false },
    { name: "rejects a day-level value", value: "2026-01-15", expected: false },
  ])("$name", ({ value, expected }) => {
    const result = parseSalesPeriod(value);
    expect(result.ok ? result : false).toEqual(expected);
  });
});

describe("createSalesAmountRecord", () => {
  it.each([
    { name: "accepts yen", amount: 1250, unit: "yen", expectedUnit: "yen" },
    {
      name: "accepts million yen",
      amount: 243780,
      unit: "million_yen",
      expectedUnit: "million_yen",
    },
  ] as const)("$name", ({ amount, unit, expectedUnit }) => {
    const result = createSalesAmountRecord({
      tenantId: "T-1",
      storeId: "S-1",
      productId: "P-1",
      period: "2026-10",
      amount,
      unit,
    });
    expect(result).toEqual({
      ok: true,
      record: {
        tenantId: "T-1",
        storeId: "S-1",
        productId: "P-1",
        period: "2026-10",
        amount,
        unit: expectedUnit,
      },
    });
    if (result.ok) expect(result.record).not.toHaveProperty("quantity");
  });

  it.each([
    {
      name: "rejects negative amount",
      amount: -1,
      unit: "yen",
      period: "2026-10",
    },
    { name: "rejects NaN", amount: Number.NaN, unit: "yen", period: "2026-10" },
    {
      name: "rejects positive infinity",
      amount: Number.POSITIVE_INFINITY,
      unit: "yen",
      period: "2026-10",
    },
    {
      name: "rejects negative infinity",
      amount: Number.NEGATIVE_INFINITY,
      unit: "million_yen",
      period: "2026-10",
    },
    {
      name: "rejects an unknown unit",
      amount: 100,
      unit: "dollars",
      period: "2026-10",
    },
    {
      name: "rejects an invalid period",
      amount: 100,
      unit: "yen",
      period: "2026-13",
    },
  ])("$name", ({ amount, unit, period }) => {
    const result = createSalesAmountRecord({
      tenantId: "T-1",
      storeId: "S-1",
      productId: "P-1",
      period,
      amount,
      unit,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toEqual(expect.any(String));
  });
});
