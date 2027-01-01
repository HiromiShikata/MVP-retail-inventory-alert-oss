import { describe, expect, it } from "vitest";
import { MemoryDeps } from "../adapter/memory";
import { importSalesAndPurchases } from "./salesImport";

const bytes = (value: string) => new TextEncoder().encode(value);
const purchaseCsv = "取引明細ID,入荷日,発注日,店舗コード,商品コード,商品名,部門名,数量\nRCV-USECASE,2026/12/19 09:00:00,2026/12/09,STORE-A,4900000000001,テスト商品,本,4";
const saleCsv = "取引明細ID,取引日時,店舗コード,商品コード,商品名,部門名,数量,販売単価,値引き後計\nTX-USECASE,2026/12/20 09:30:00,STORE-A,4900000000001,テスト商品,本,2,500,1000";
const deps = () => { const value = new MemoryDeps(); value.storesData.push({ id: "S-1", name: "テスト店舗A", departments: ["本"], code: "STORE-A" }); value.productsData.push({ id: "P-1", name: "テスト商品", code: "4900000000001", jan: "4900000000001", department: "本", condition: "new", price: 500, leadTimeDays: 7, safetyStock: 0, targetStock: 0 }); value.stocks.push({ storeId: "S-1", productId: "P-1", onHand: 10, inTransit: 0, onOrder: 0, asOf: "2026-12-18" }); return value; };

describe("importSalesAndPurchases purchase receipts", () => {
  it("persists a purchase receipt with orderedOn, skips sales, and remains idempotent", async () => {
    const value = deps();
    await importSalesAndPurchases(value, bytes(purchaseCsv), "2026-12-22T00:00:00Z", undefined, true);
    await importSalesAndPurchases(value, bytes(purchaseCsv), "2026-12-23T00:00:00Z", undefined, true);
    await importSalesAndPurchases(value, bytes(saleCsv), "2026-12-23T00:00:00Z", undefined, true);
    expect(value.purchaseReceiptsData).toHaveLength(1);
    expect(value.purchaseReceiptsData[0]).toEqual(expect.objectContaining({ id: "smaregi-purchase:RCV-USECASE:4900000000001:1", storeId: "S-1", productId: "P-1", orderedOn: "2026-12-09", receivedOn: "2026-12-19", quantity: 4, supplierName: null }));
    expect(value.stocks[0]?.onHand).toBe(12);
  });
});
