import type { Condition } from "./entities";

export type PurchaseReceipt = {
  id: string;
  storeId: string;
  productId: string;
  orderedOn: string | null;
  receivedOn: string;
  quantity: number;
  supplierName: string | null;
};
export type StoreProductStock = {
  asOf: string;
  onHand: number;
  inTransit: number;
  onOrder: number;
  soldLast28Days: number;
  averageDailySales28: number;
  stockDays: number | null;
  oldestRemainingAgeDays: number | null;
  leadTime: {
    sampleCount: number;
    minDays: number | null;
    medianDays: number | null;
    maxDays: number | null;
  };
  judgement:
    | { kind: "noSales" }
    | { kind: "noLeadTimeSample" }
    | {
        kind: "judged";
        status: "最短でも欠品" | "中央値で欠品" | "最大で欠品" | "最大まで持つ";
        orderDeadline: string;
      };
  ageBuckets: {
    bucket: "0-30" | "31-60" | "61-90" | "91-180" | "181-" | "unknown";
    quantity: number;
  }[];
  receiptLots: {
    receipt: PurchaseReceipt;
    remainingQuantity: number;
    ageDays: number;
    leadTimeDays: number | null;
  }[];
  unknownRemainingQuantity: number;
};
export type StoreProductStockView = {
  asOf: string;
  storeId: string;
  storeName: string;
  productId: string;
  productName: string;
  productJan: string;
  department: string;
  condition: Condition;
  stock: StoreProductStock;
};
const day = (value: string) => Date.parse(`${value}T00:00:00Z`);
const daysBetween = (from: string, to: string) =>
  Math.round((day(to) - day(from)) / 86400000);
const addDays = (value: string, count: number) =>
  new Date(day(value) + count * 86400000).toISOString().slice(0, 10);
export const buildStoreProductStock = (input: {
  asOf: string;
  onHand: number;
  inTransit: number;
  onOrder: number;
  soldLast28Days: number;
  receipts: PurchaseReceipt[];
}): StoreProductStock => {
  const receipts = [...input.receipts].sort(
    (a, b) =>
      b.receivedOn.localeCompare(a.receivedOn) || a.id.localeCompare(b.id),
  );
  let unknownRemainingQuantity = Math.max(input.onHand, 0);
  const receiptLots = receipts.map((receipt) => {
    const allocated = Math.min(unknownRemainingQuantity, receipt.quantity);
    unknownRemainingQuantity -= allocated;
    return {
      receipt,
      remainingQuantity: allocated,
      ageDays: daysBetween(receipt.receivedOn, input.asOf),
      leadTimeDays: receipt.orderedOn
        ? daysBetween(receipt.orderedOn, receipt.receivedOn)
        : null,
    };
  });
  const ageBuckets = (
    ["0-30", "31-60", "61-90", "91-180", "181-", "unknown"] as const
  ).map((bucket) => ({ bucket, quantity: 0 }));
  for (const lot of receiptLots) {
    if (!lot.remainingQuantity) continue;
    const index =
      lot.ageDays <= 30
        ? 0
        : lot.ageDays <= 60
          ? 1
          : lot.ageDays <= 90
            ? 2
            : lot.ageDays <= 180
              ? 3
              : 4;
    ageBuckets[index].quantity += lot.remainingQuantity;
  }
  ageBuckets[5].quantity = unknownRemainingQuantity;
  const windowStart = addDays(input.asOf, -364);
  const leadSamples = receiptLots
    .filter(
      (lot) =>
        lot.receipt.orderedOn !== null &&
        lot.receipt.receivedOn >= windowStart &&
        lot.receipt.receivedOn <= input.asOf,
    )
    .map((lot) => lot.leadTimeDays as number)
    .sort((a, b) => a - b);
  const medianDays =
    leadSamples.length === 0
      ? null
      : leadSamples.length % 2
        ? leadSamples[(leadSamples.length - 1) / 2]
        : (leadSamples[leadSamples.length / 2 - 1] +
            leadSamples[leadSamples.length / 2]) /
          2;
  const averageDailySales28 = input.soldLast28Days / 28;
  const stockDays =
    input.soldLast28Days === 0 ? null : input.onHand / averageDailySales28;
  const leadTime = {
    sampleCount: leadSamples.length,
    minDays: leadSamples[0] ?? null,
    medianDays,
    maxDays: leadSamples.at(-1) ?? null,
  };
  const remainingAges = receiptLots
    .filter((lot) => lot.remainingQuantity > 0)
    .map((lot) => lot.ageDays);
  let judgement: StoreProductStock["judgement"];
  if (input.soldLast28Days === 0) judgement = { kind: "noSales" };
  else if (!leadSamples.length) judgement = { kind: "noLeadTimeSample" };
  else {
    const status =
      stockDays! < leadTime.minDays!
        ? "最短でも欠品"
        : stockDays! < leadTime.medianDays!
          ? "中央値で欠品"
          : stockDays! < leadTime.maxDays!
            ? "最大で欠品"
            : "最大まで持つ";
    judgement = {
      kind: "judged",
      status,
      orderDeadline: addDays(
        input.asOf,
        Math.floor(stockDays! - leadTime.maxDays!),
      ),
    };
  }
  return {
    ...input,
    averageDailySales28,
    stockDays,
    oldestRemainingAgeDays: remainingAges.length
      ? Math.max(...remainingAges)
      : null,
    leadTime,
    judgement,
    ageBuckets,
    receiptLots,
    unknownRemainingQuantity,
  };
};
