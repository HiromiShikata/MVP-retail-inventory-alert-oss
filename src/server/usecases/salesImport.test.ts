import { describe, expect, it } from "vitest";
import { MemoryDeps } from "../adapter/memory";
import type { Product, Store } from "../domain/types";
import { smaregiPurchaseCsv } from "../domain/__fixtures__/import/smaregiPurchase";
import { smaregiSalesCsv } from "../domain/__fixtures__/import/smaregiSales";
import { yayoiSalesCsv } from "../domain/__fixtures__/import/yayoiSales";
import { importSalesAndPurchases } from "./salesImport";

const importedAt = "2026-12-22T00:00:00Z";
const store: Store = { id: "S-001", name: "テスト店舗A", code: "STORE-A", departments: ["book"] };
const product: Product = { id: "P-001", name: "テスト商品", code: "4900000000001", jan: "4900000000001", department: "book", condition: "new", price: 500, leadTimeDays: 7, safetyStock: 0, targetStock: 0 };

const createDeps = (onHand?: number) => {
  const deps = new MemoryDeps();
  deps.storesData.push(store);
  deps.productsData.push(product);
  if (onHand !== undefined) deps.stocks.push({ storeId: store.id, productId: product.id, onHand, inTransit: 0, onOrder: 0, asOf: "2026-12-20" });
  return deps;
};

const importCsv = (deps: MemoryDeps, csv: string) => importSalesAndPurchases(deps, new TextEncoder().encode(csv), importedAt, undefined, true);

describe("importSalesAndPurchases", () => {
  it("is idempotent for repeated sales bytes", async () => {
    const deps = createDeps(10);

    const first = await importCsv(deps, smaregiSalesCsv);
    const salesAfterFirst = await deps.sales.list(store.id, product.id);
    const stockAfterFirst = (await deps.stock.list(store.id, product.id))[0];
    const second = await importCsv(deps, smaregiSalesCsv);

    expect(first.inserted).toBe(2);
    expect(second.inserted).toBe(0);
    expect(second.duplicates).toBe(2);
    expect(await deps.sales.list(store.id, product.id)).toEqual(salesAfterFirst);
    expect((await deps.stock.list(store.id, product.id))[0]).toEqual(stockAfterFirst);
  });

  it("aggregates sales by store, product and date", async () => {
    const deps = createDeps();

    const result = await importCsv(deps, smaregiSalesCsv);

    expect(result.inserted).toBe(2);
    expect(await deps.sales.list(store.id, product.id)).toEqual([{ storeId: "S-001", productId: "P-001", soldOn: "2026-12-20", quantity: 3, amount: 1350 }]);
  });

  it("updates stock by purchases minus sales", async () => {
    const deps = createDeps(10);

    await importCsv(deps, smaregiPurchaseCsv);
    await importCsv(deps, smaregiSalesCsv);

    expect((await deps.stock.list(store.id, product.id))[0]?.onHand).toBe(11);
  });

  it("releases a claimed line when stock persistence fails", async () => {
    const deps = createDeps();
    const failure = new Error("stock persistence failed");
    const upsert = deps.stock.upsert;
    let fail = true;
    deps.stock.upsert = async (value) => {
      if (fail) {
        fail = false;
        throw failure;
      }
      return upsert(value);
    };

    await expect(importCsv(deps, smaregiSalesCsv)).rejects.toBe(failure);
    await importCsv(deps, smaregiSalesCsv);

    expect(await deps.sales.list(store.id, product.id)).toEqual([{ storeId: "S-001", productId: "P-001", soldOn: "2026-12-20", quantity: 3, amount: 1350 }]);
  });

  it("registers an unknown store and product while importing sales", async () => {
    const deps = createDeps();
    deps.storesData.length = 0;
    deps.productsData.length = 0;

    const result = await importCsv(deps, smaregiSalesCsv.replaceAll("STORE-A", "STORE-UNKNOWN").replaceAll("4900000000001", "4900000000002").replaceAll("テスト商品", "新商品").replaceAll("本", "新部門"));

    expect(result.inserted).toBe(2);
    expect(result.rejected).toEqual([]);
    expect(deps.storesData).toHaveLength(1);
    expect(deps.storesData[0]).toMatchObject({ code: "STORE-UNKNOWN", name: "STORE-UNKNOWN" });
    expect(deps.productsData).toHaveLength(1);
    expect(deps.productsData[0]).toMatchObject({ code: "4900000000002", jan: "4900000000002", name: "新商品", department: "unclassified" });
  });

  it("registers an unknown Yayoi product while importing sales", async () => {
    const deps = new MemoryDeps();
    deps.storesData.push(store);

    const result = await importCsv(deps, yayoiSalesCsv);

    expect(result.rejected).toEqual([]);
    expect(result.inserted).toBe(1);
    expect(deps.productsData).toHaveLength(1);
    expect(deps.productsData[0]).toMatchObject({ code: "4900000000001", jan: "4900000000001", name: "テスト商品", department: "unclassified", price: 500 });
  });

  it("reports an unknown format", async () => {
    const result = await importCsv(new MemoryDeps(), "a,b\n1,2");

    expect(result).toEqual({ format: null, inserted: 0, duplicates: 0, rejected: [{ line: 1, reason: "形式を判別できません" }] });
  });
});
