import { describe, expect, it } from "vitest";
import { buildStoreProductStock, type PurchaseReceipt } from "./storeProductStock";

const receipts: PurchaseReceipt[] = [
  { id: "R1", storeId: "S-1", productId: "P-1", orderedOn: "2026-12-09", receivedOn: "2026-12-16", quantity: 8, supplierName: null },
  { id: "R2", storeId: "S-1", productId: "P-1", orderedOn: "2026-11-19", receivedOn: "2026-11-29", quantity: 6, supplierName: null },
  { id: "R3", storeId: "S-1", productId: "P-1", orderedOn: "2026-10-31", receivedOn: "2026-11-06", quantity: 9, supplierName: null },
  { id: "R4", storeId: "S-1", productId: "P-1", orderedOn: "2026-09-28", receivedOn: "2026-10-10", quantity: 10, supplierName: null },
  { id: "R5", storeId: "S-1", productId: "P-1", orderedOn: "2026-08-18", receivedOn: "2026-08-26", quantity: 8, supplierName: null },
  { id: "R6", storeId: "S-1", productId: "P-1", orderedOn: "2026-06-28", receivedOn: "2026-07-12", quantity: 9, supplierName: null },
  { id: "R7", storeId: "S-1", productId: "P-1", orderedOn: "2026-05-28", receivedOn: "2026-06-02", quantity: 10, supplierName: null },
];
const input = (onHand: number, soldLast28Days = 22) => ({ asOf: "2026-12-24", onHand, inTransit: 2, onOrder: 3, soldLast28Days, receipts });

describe("buildStoreProductStock", () => {
  it("allocates on-hand FIFO lots newest first and reports age buckets and oldest remaining age", () => {
    const stock = buildStoreProductStock(input(34));
    expect(stock.receiptLots.map(({ receipt, remainingQuantity }) => [receipt.id, remainingQuantity])).toEqual([["R1", 8], ["R2", 6], ["R3", 9], ["R4", 10], ["R5", 1], ["R6", 0], ["R7", 0]]);
    expect(stock.unknownRemainingQuantity).toBe(0);
    expect(stock.receiptLots[0]).toMatchObject({ ageDays: 8, leadTimeDays: 7 });
    expect(stock.receiptLots.at(-1)).toMatchObject({ ageDays: 205, leadTimeDays: 5 });
    expect(stock.oldestRemainingAgeDays).toBe(120);
    expect(stock.ageBuckets).toEqual([
      { bucket: "0-30", quantity: 14 }, { bucket: "31-60", quantity: 9 }, { bucket: "61-90", quantity: 10 },
      { bucket: "91-180", quantity: 1 }, { bucket: "181-", quantity: 0 }, { bucket: "unknown", quantity: 0 },
    ]);
  });

  it.each([
    { name: "puts stock beyond all lots in unknown quantity", onHand: 64, unknown: 4, remaining: 60 },
    { name: "leaves every lot empty when on hand is zero", onHand: 0, unknown: 0, remaining: 0 },
  ])("$name", ({ onHand, unknown, remaining }) => {
    const stock = buildStoreProductStock(input(onHand));
    expect(stock.unknownRemainingQuantity).toBe(unknown);
    expect(stock.receiptLots.reduce((sum, lot) => sum + lot.remainingQuantity, 0)).toBe(remaining);
    if (onHand === 0) expect(stock.oldestRemainingAgeDays).toBeNull();
  });

  it("computes the 365-day lead-time sample statistics and keeps out-of-window lot lead time", () => {
    const stock = buildStoreProductStock(input(34));
    expect(stock.leadTime).toEqual({ sampleCount: 7, minDays: 5, medianDays: 8, maxDays: 14 });
    expect(stock.receiptLots.every((lot) => lot.leadTimeDays !== null)).toBe(true);
    const outside = { ...receipts[0], id: "OLD", orderedOn: "2025-01-01", receivedOn: "2025-12-20" };
    const result = buildStoreProductStock({ ...input(0), receipts: [outside, { ...receipts[1], orderedOn: null }] });
    expect(result.leadTime.sampleCount).toBe(0);
    expect(result.leadTime).toMatchObject({ minDays: null, medianDays: null, maxDays: null });
    expect(result.receiptLots.map((lot) => lot.leadTimeDays)).toEqual([null, 353]);
  });

  it("computes average daily sales and stock days only from the supplied 28-day sales", () => {
    const stock = buildStoreProductStock(input(34));
    expect(stock.averageDailySales28).toBeCloseTo(22 / 28, 10);
    expect(stock.stockDays).toBeCloseTo(34 / (22 / 28), 1);
  });

  it.each([
    { stockDays: 4.9, status: "最短でも欠品" }, { stockDays: 5, status: "中央値で欠品" }, { stockDays: 7.9, status: "中央値で欠品" },
    { stockDays: 8, status: "最大で欠品" }, { stockDays: 13.9, status: "最大で欠品" }, { stockDays: 14, status: "最大まで持つ" }, { stockDays: 43.3, status: "最大まで持つ" },
  ] as const)("judges stockDays $stockDays with strict thresholds", ({ stockDays, status }) => {
    const sold = 28;
    const stock = buildStoreProductStock({ ...input(stockDays), onHand: stockDays, soldLast28Days: sold, receipts });
    expect(stock.judgement.kind).toBe("judged");
    if (stock.judgement.kind === "judged") expect(stock.judgement.status).toBe(status);
  });

  it.each([
    { name: "uses a positive deadline offset", onHand: 34, sold: 22, expected: "2027-01-22" },
    { name: "floors a negative deadline offset", onHand: 4.9, sold: 28, expected: "2026-12-14" },
  ])("$name", ({ onHand, sold, expected }) => {
    const stock = buildStoreProductStock({ ...input(onHand, sold), receipts });
    expect(stock.judgement).toMatchObject({ kind: "judged", orderDeadline: expected });
  });

  it.each([
    { name: "no sales wins over lead-time samples", soldLast28Days: 0, receipts },
    { name: "no lead-time sample follows positive sales", soldLast28Days: 1, receipts: receipts.map((receipt) => ({ ...receipt, orderedOn: null })) },
  ])("returns $name", ({ soldLast28Days, receipts: testReceipts }) => {
    const stock = buildStoreProductStock({ ...input(10, soldLast28Days), receipts: testReceipts });
    expect(stock.judgement).toEqual({ kind: soldLast28Days === 0 ? "noSales" : "noLeadTimeSample" });
  });
});
