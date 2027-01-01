import { describe, expect, it } from "vitest";
import { MemoryDeps } from "../adapter/memory";
import type { Product, Store } from "./types";
import {
  decodeImportBytes,
  detectImportFormat,
  parseCsvRecords,
  parseImportLines,
} from "./salesImport";
import { importSalesAndPurchases } from "../usecases/salesImport";
import { smaregiPurchaseCsv } from "./__fixtures__/import/smaregiPurchase";
import { smaregiSalesCsv } from "./__fixtures__/import/smaregiSales";
import { smaregiSalesShiftJisBytes } from "./__fixtures__/import/smaregiSalesShiftJis";
import { yayoiPurchaseCsv } from "./__fixtures__/import/yayoiPurchase";
import { yayoiSalesCsv } from "./__fixtures__/import/yayoiSales";

const bytes = (text: string) => new TextEncoder().encode(text);
const yayoiRecords = (text: string) => parseCsvRecords(text);

describe("decodeImportBytes", () => {
  it.each([
    { name: "decodes UTF-8", input: bytes("テスト店舗"), expected: "テスト店舗" },
    { name: "strips a UTF-8 BOM", input: new Uint8Array([0xef, 0xbb, 0xbf, ...bytes("商品")]), expected: "商品" },
    { name: "decodes Shift_JIS fixture bytes", input: smaregiSalesShiftJisBytes, expected: "テスト,SX-1" },
  ])("$name", ({ input, expected }) => {
    expect(decodeImportBytes(input)).toBe(expected);
  });
});

describe("parseCsvRecords", () => {
  it("parses quoted commas, doubled quotes, embedded line breaks, CRLF and a BOM", () => {
    expect(parseCsvRecords('\uFEFFname,description\r\n"商品,特別","彼は""テスト""\n二行目"\r\n\r\n')).toEqual([
      ["name", "description"],
      ["商品,特別", "彼は\"テスト\"\n二行目"],
    ]);
  });
});

describe("detectImportFormat", () => {
  it.each([
    { name: "detects Smaregi sales", records: parseCsvRecords(smaregiSalesCsv), expected: "smaregi-sales" },
    { name: "detects Smaregi purchase", records: parseCsvRecords(smaregiPurchaseCsv), expected: "smaregi-purchase" },
    { name: "detects Yayoi sales by 58 columns", records: yayoiRecords(yayoiSalesCsv), expected: "yayoi-sales" },
    { name: "detects Yayoi purchase by 52 columns", records: yayoiRecords(yayoiPurchaseCsv), expected: "yayoi-purchase" },
    { name: "rejects an unsupported header", records: [["商品コード", "数量"]], expected: null },
  ] as const)("$name", ({ records, expected }) => {
    expect(detectImportFormat(records)).toBe(expected);
  });
});

describe("parseImportLines", () => {
  it.each([
    {
      name: "parses Smaregi sales by header names and date part",
      format: "smaregi-sales" as const,
      records: parseCsvRecords(smaregiSalesCsv),
      expected: [
        { line: 2, sourceKey: "smaregi-sales:TX-001", kind: "sale", storeCode: "STORE-A", storeName: "", productJan: "4900000000001", productName: "テスト商品", department: "本", unitPrice: 500, date: "2026-12-20", quantity: 2, amount: 900, orderedOn: null },
        { line: 3, sourceKey: "smaregi-sales:TX-002", kind: "sale", storeCode: "STORE-A", storeName: "", productJan: "4900000000001", productName: "テスト商品", department: "本", unitPrice: 500, date: "2026-12-20", quantity: 1, amount: 450, orderedOn: null },
      ],
    },
    {
      name: "parses Smaregi purchase with occurrence keys and store name",
      format: "smaregi-purchase" as const,
      records: parseCsvRecords(smaregiPurchaseCsv),
      expected: { line: 2, sourceKey: "smaregi-purchase:RCV-001:4900000000001:1", kind: "purchase", storeCode: "STORE-A", storeName: "テスト店舗A", productJan: "4900000000001", productName: "テスト商品", department: "本", unitPrice: null, date: "2026-12-19", quantity: 4, amount: null, orderedOn: null },
    },
    {
      name: "parses Yayoi sales by the specified positions",
      format: "yayoi-sales" as const,
      records: yayoiRecords(yayoiSalesCsv),
      expected: { line: 1, sourceKey: "yayoi-sales:VOUCHER-001:1", kind: "sale", storeCode: "STORE-A", storeName: "", productJan: "4900000000001", productName: "テスト商品", department: "", unitPrice: 500, date: "2026-12-20", quantity: 3, amount: 1500, orderedOn: null },
    },
    {
      name: "parses Yayoi purchase by the specified positions",
      format: "yayoi-purchase" as const,
      records: yayoiRecords(yayoiPurchaseCsv),
      expected: { line: 1, sourceKey: "yayoi-purchase:VOUCHER-002:1", kind: "purchase", storeCode: "STORE-A", storeName: "", productJan: "4900000000001", productName: "テスト商品", department: "", unitPrice: null, date: "2026-12-19", quantity: 5, amount: null, orderedOn: null },
    },
  ])("$name", ({ format, records, expected }) => {
    expect(parseImportLines(format, records)).toEqual({ lines: Array.isArray(expected) ? expected : [expected], rejected: [] });
  });

  it.each([
    { name: "rejects an invalid calendar date", change: (row: string[]) => { row[1] = "2026/02/30 09:00:00"; }, reason: "日付が不正です" },
    { name: "rejects a non-numeric quantity", change: (row: string[]) => { row[6] = "many"; }, reason: "数量が数値ではありません" },
    { name: "rejects a missing product code", change: (row: string[]) => { row[3] = ""; }, reason: "商品コードがありません" },
    { name: "rejects a missing store code", change: (row: string[]) => { row[2] = ""; }, reason: "店舗コードがありません" },
  ])("$name", ({ change, reason }) => {
    const records = parseCsvRecords(smaregiSalesCsv);
    change(records[1]);
    expect(parseImportLines("smaregi-sales", records).rejected).toEqual([{ line: 2, reason }]);
  });

  it.each([
    { name: "parses Reiwa year 6", value: "061220", expectedDate: "2024-12-20", expectedRejected: [] },
    { name: "parses Reiwa year 1", value: "010101", expectedDate: "2019-01-01", expectedRejected: [] },
    { name: "rejects Reiwa year 0", value: "000101", expectedDate: null, expectedRejected: [{ line: 1, reason: "日付が不正です" }] },
    { name: "rejects an invalid Reiwa calendar date", value: "060230", expectedDate: null, expectedRejected: [{ line: 1, reason: "日付が不正です" }] },
  ])("$name", ({ value, expectedDate, expectedRejected }) => {
    const records = yayoiRecords(yayoiSalesCsv);
    records[0][3] = value;
    const result = parseImportLines("yayoi-sales", records);
    expect(result.rejected).toEqual(expectedRejected);
    expect(result.lines[0]?.date ?? null).toBe(expectedDate);
  });

  it.each([
    {
      name: "uses the Smaregi after-discount total",
      format: "smaregi-sales" as const,
      records: parseCsvRecords(smaregiSalesCsv),
      expectedAmount: 900,
    },
    {
      name: "falls back to Smaregi unit price times quantity",
      format: "smaregi-sales" as const,
      records: parseCsvRecords(smaregiSalesCsv.replace(",900", ",")),
      expectedAmount: 1000,
    },
    {
      name: "uses unit price times quantity for Yayoi sales",
      format: "yayoi-sales" as const,
      records: yayoiRecords(yayoiSalesCsv),
      expectedAmount: 1500,
    },
    {
      name: "leaves amount null when a sale has no price",
      format: "smaregi-sales" as const,
      records: parseCsvRecords("取引明細ID,取引日時,店舗コード,商品コード,商品名,部門名,数量\nTX-NO-PRICE,2026/12/20 09:30:00,STORE-A,4900000000001,テスト商品,本,2"),
      expectedAmount: null,
    },
  ])("$name", ({ format, records, expectedAmount }) => {
    expect(parseImportLines(format, records).lines[0]).toMatchObject({ amount: expectedAmount });
  });
});

const existingProduct: Product = { id: "P-1", name: "既存商品", code: "4900000000001", jan: "4900000000001", department: "book", condition: "new", price: 500, leadTimeDays: 7, safetyStock: 0, targetStock: 0 };
const existingStore = { id: "S-1", name: "テスト店舗A", departments: ["book"], code: "STORE-A" } as Store & { code: string };

const importDeps = () => {
  const deps = new MemoryDeps();
  deps.storesData.push(existingStore);
  deps.productsData.push(existingProduct);
  return deps;
};

describe("importSalesAndPurchases", () => {
  it("is idempotent and aggregates sales by date, store and product", async () => {
    const deps = importDeps();
    deps.stocks.push({ storeId: "S-1", productId: "P-1", onHand: 10, inTransit: 2, onOrder: 1, asOf: "2026-12-18" });
    const first = await importSalesAndPurchases(deps, bytes(smaregiSalesCsv), "2026-12-22T00:00:00Z", undefined, true);
    const second = await importSalesAndPurchases(deps, bytes(smaregiSalesCsv), "2026-12-23T00:00:00Z", undefined, true);
    expect(first).toMatchObject({ format: "smaregi-sales", inserted: 2, duplicates: 0, rejected: [] });
    expect(second).toMatchObject({ format: "smaregi-sales", inserted: 0, duplicates: 2, rejected: [] });
    expect(deps.salesData).toEqual([{ storeId: "S-1", productId: "P-1", soldOn: "2026-12-20", quantity: 3, amount: 1350 }]);
    expect(deps.stocks[0]).toMatchObject({ onHand: 7, inTransit: 2, onOrder: 1, asOf: "2026-12-20" });
  });

  it("applies the stock formula previous stock plus purchases minus sales", async () => {
    const deps = importDeps();
    deps.stocks.push({ storeId: "S-1", productId: "P-1", onHand: 10, inTransit: 0, onOrder: 0, asOf: "2026-12-18" });
    await importSalesAndPurchases(deps, bytes(smaregiPurchaseCsv), "2026-12-22T00:00:00Z", undefined, true);
    await importSalesAndPurchases(deps, bytes(smaregiSalesCsv), "2026-12-22T00:00:00Z", undefined, true);
    expect(deps.stocks[0].onHand).toBe(11);
  });

  it("creates a Smaregi product only when its department exists", async () => {
    const deps = importDeps();
    const csv = "取引明細ID,取引日時,店舗コード,商品コード,商品名,部門名,数量,販売単価,値引き後計\nTX-NEW,2026/12/20 09:30:00,STORE-A,4900000000002,新しい商品,本,1,700,700";
    const result = await importSalesAndPurchases(deps, bytes(csv), "2026-12-22T00:00:00Z", undefined, true);
    expect(result.rejected).toEqual([]);
    expect(deps.productsData).toContainEqual(expect.objectContaining({ jan: "4900000000002", name: "新しい商品", code: "4900000000002", department: "book", condition: "new", price: 700 }));
  });

  it("matches a Smaregi purchase store by name when its store code is absent", async () => {
    const deps = importDeps();
    const csv = smaregiPurchaseCsv.replace("STORE-A", "STORE-X");
    const result = await importSalesAndPurchases(deps, bytes(csv), "2026-12-22T00:00:00Z", undefined, true);
    expect(result).toMatchObject({ inserted: 1, rejected: [] });
    expect(deps.stocks[0]).toMatchObject({ storeId: "S-1", productId: "P-1", onHand: 4 });
  });

  it("creates a new Smaregi purchase product in an existing department", async () => {
    const deps = importDeps();
    const csv = smaregiPurchaseCsv.replaceAll("4900000000001", "4900000000003").replace("テスト商品", "新しい仕入商品");
    const result = await importSalesAndPurchases(deps, bytes(csv), "2026-12-22T00:00:00Z", undefined, true);
    expect(result.rejected).toEqual([]);
    expect(deps.productsData).toContainEqual(expect.objectContaining({ jan: "4900000000003", name: "新しい仕入商品", department: "book", price: 0 }));
  });

  it("registers a Yayoi product that is not registered", async () => {
    const deps = importDeps();
    const csv = yayoiSalesCsv.replace("4900000000001", "4900000000099");
    const result = await importSalesAndPurchases(deps, bytes(csv), "2026-12-22T00:00:00Z", undefined, true);
    expect(result.rejected).toEqual([]);
    expect(result.inserted).toBe(1);
    expect(deps.productsData).toContainEqual(expect.objectContaining({ jan: "4900000000099" }));
  });

  it("updates a Smaregi product to the file department", async () => {
    const deps = importDeps();
    const csv = smaregiSalesCsv.replaceAll(",本,", ",ゲーム,");
    const result = await importSalesAndPurchases(deps, bytes(csv), "2026-12-22T00:00:00Z", undefined, true);
    expect(result.rejected).toEqual([]);
    expect(result.inserted).toBe(2);
    expect(deps.productsData).toContainEqual(expect.objectContaining({ jan: "4900000000001", department: "game" }));
  });

  it("registers a store that cannot be matched", async () => {
    const deps = importDeps();
    const csv = smaregiSalesCsv.replaceAll("STORE-A", "STORE-X");
    const result = await importSalesAndPurchases(deps, bytes(csv), "2026-12-22T00:00:00Z", undefined, true);
    expect(result.rejected).toEqual([]);
    expect(result.inserted).toBe(2);
    expect(deps.storesData).toContainEqual(expect.objectContaining({ code: "STORE-X" }));
  });

  it("returns a format rejection for unknown input", async () => {
    const result = await importSalesAndPurchases(importDeps(), bytes("not,a,supported,file"), "2026-12-22T00:00:00Z", undefined, true);
    expect(result).toEqual({ format: null, inserted: 0, duplicates: 0, rejected: [{ line: 1, reason: "形式を判別できません" }] });
  });
});

describe("purchase orderedOn parsing", () => {
  it.each([
    { name: "normalizes 発注日", header: "取引明細ID,入荷日,発注日,店舗コード,商品コード,商品名,部門名,数量", row: "RCV-ORDERED,2026/12/19 09:00:00,2026-12-09,STORE-A,4900000000001,テスト商品,本,4", expected: "2026-12-09" },
    { name: "normalizes slash 発注日", header: "取引明細ID,入荷日,発注日,店舗コード,商品コード,商品名,部門名,数量", row: "RCV-SLASH,2026/12/19 09:00:00,2026/12/09,STORE-A,4900000000001,テスト商品,本,4", expected: "2026-12-09" },
    { name: "uses null for empty 発注日", header: "取引明細ID,入荷日,発注日,店舗コード,商品コード,商品名,部門名,数量", row: "RCV-EMPTY,2026/12/19 09:00:00,,STORE-A,4900000000001,テスト商品,本,4", expected: null },
    { name: "uses null when 発注日 is absent", header: "取引明細ID,入荷日,店舗コード,商品コード,商品名,部門名,数量", row: "RCV-ABSENT,2026/12/19 09:00:00,STORE-A,4900000000001,テスト商品,本,4", expected: null },
  ])("$name", ({ header, row, expected }) => {
    const result = parseImportLines("smaregi-purchase", parseCsvRecords(`${header}\n${row}`));
    expect(result.lines[0]?.orderedOn ?? null).toBe(expected);
  });

  it.each([
    { name: "rejects an unparseable 発注日", orderedOn: "abc", expectsRejection: true },
    { name: "rejects an invalid calendar 発注日", orderedOn: "2026/13/45", expectsRejection: true },
    { name: "keeps an empty 発注日 as null", orderedOn: "", expectsRejection: false },
  ])("$name", ({ orderedOn, expectsRejection }) => {
    const header = "入荷ID,入荷店舗,入荷日,発注日,店舗コード,商品コード,商品名,部門名,数量";
    const row = `RCV-ORDERED,テスト店舗A,2026/12/19 09:00:00,${orderedOn},STORE-A,4900000000001,テスト商品,本,4`;
    const result = parseImportLines("smaregi-purchase", parseCsvRecords(`${header}\n${row}`));
    if (expectsRejection) {
      expect(result.rejected).toHaveLength(1);
      expect(result.rejected[0]?.line).toBe(2);
      expect(result.lines).toEqual([]);
    } else {
      expect(result.rejected).toEqual([]);
      expect(result.lines).toHaveLength(1);
      expect(result.lines[0]?.orderedOn ?? null).toBeNull();
    }
  });

  it("always sets orderedOn to null on a sale line", () => {
    const result = parseImportLines("smaregi-sales", parseCsvRecords("取引明細ID,取引日時,店舗コード,商品コード,商品名,部門名,数量,販売単価,値引き後計\nTX-ORDERED,2026/12/20 09:30:00,STORE-A,4900000000001,テスト商品,本,2,500,1000"));
    expect(result.lines[0]?.orderedOn).toBeNull();
  });
});

describe("purchase receipt persistence", () => {
  it("records purchases, not sales, and de-duplicates the same source key", async () => {
    const deps = importDeps();
    const purchase = "取引明細ID,入荷日,発注日,店舗コード,商品コード,商品名,部門名,数量\nRCV-PERSIST,2026/12/19 09:00:00,2026/12/09,STORE-A,4900000000001,テスト商品,本,4";
    const sale = "取引明細ID,取引日時,店舗コード,商品コード,商品名,部門名,数量,販売単価,値引き後計\nTX-PERSIST,2026/12/20 09:30:00,STORE-A,4900000000001,テスト商品,本,2,500,1000";
    await importSalesAndPurchases(deps, bytes(purchase), "2026-12-22T00:00:00Z", undefined, true);
    await importSalesAndPurchases(deps, bytes(purchase), "2026-12-23T00:00:00Z", undefined, true);
    await importSalesAndPurchases(deps, bytes(sale), "2026-12-23T00:00:00Z", undefined, true);
    expect(deps.purchaseReceiptsData).toEqual([{ id: "smaregi-purchase:RCV-PERSIST:4900000000001:1", storeId: "S-1", productId: "P-1", orderedOn: "2026-12-09", receivedOn: "2026-12-19", quantity: 4, supplierName: null }]);
    expect(deps.stocks[0]?.onHand).toBe(2);
  });
});
