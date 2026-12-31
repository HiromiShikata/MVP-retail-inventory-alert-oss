export type SalesAmountUnit = "yen" | "million_yen";
export type SalesPeriod = string;

export type SalesAmountRecord = {
  tenantId: string;
  storeId: string;
  productId: string;
  period: SalesPeriod;
  amount: number;
  unit: SalesAmountUnit;
};

export type SalesAmountRecordInput = Omit<
  SalesAmountRecord,
  "period" | "unit"
> & { period: string; unit: string };

export const parseSalesPeriod = (
  value: string,
): { ok: true; period: SalesPeriod } | { ok: false; reason: string } => {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(value))
    return { ok: false, reason: "period must be YYYY-MM" };
  return { ok: true, period: value };
};

export const createSalesAmountRecord = (
  input: SalesAmountRecordInput,
): { ok: true; record: SalesAmountRecord } | { ok: false; reason: string } => {
  const period = parseSalesPeriod(input.period);
  if (!period.ok) return period;
  if (input.unit !== "yen" && input.unit !== "million_yen")
    return { ok: false, reason: "unit is not supported" };
  if (!Number.isFinite(input.amount) || input.amount < 0)
    return { ok: false, reason: "amount must be a non-negative finite number" };
  return {
    ok: true,
    record: {
      tenantId: input.tenantId,
      storeId: input.storeId,
      productId: input.productId,
      period: period.period,
      amount: input.amount,
      unit: input.unit,
    },
  };
};
