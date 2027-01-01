import { describe, expect, it } from "vitest";
import { MemoryDeps } from "../adapter/memory";
import { ForbiddenError } from "../domain/errors";
import { smaregiPurchaseCsv } from "../domain/__fixtures__/import/smaregiPurchase";
import { smaregiSalesCsv } from "../domain/__fixtures__/import/smaregiSales";
import { yayoiPurchaseCsv } from "../domain/__fixtures__/import/yayoiPurchase";
import { yayoiSalesCsv } from "../domain/__fixtures__/import/yayoiSales";
import { importSalesAndPurchases } from "./salesImport";

const importedAt = "2026-12-25T00:00:00Z";
const bytes = (csv: string) => new TextEncoder().encode(csv);
const importCsv = (deps: MemoryDeps, csv: string) => importSalesAndPurchases(deps, bytes(csv), importedAt, undefined, true);

const cases = [
  { name: "smaregi sales", csv: smaregiSalesCsv, rows: 2, storeName: "STORE-A", department: "book", price: 500, format: "smaregi-sales" },
  { name: "smaregi purchase", csv: smaregiPurchaseCsv, rows: 1, storeName: "テスト店舗A", department: "book", price: 0, format: "smaregi-purchase" },
  { name: "yayoi sales", csv: yayoiSalesCsv, rows: 1, storeName: "STORE-A", department: "unclassified", price: 500, format: "yayoi-sales" },
  { name: "yayoi purchase", csv: yayoiPurchaseCsv, rows: 1, storeName: "STORE-A", department: "unclassified", price: 0, format: "yayoi-purchase" },
] as const;

const departmentCases = [
  ["本", "book"], ["コミック", "book"], ["本・コミック", "book"],
  ["ゲーム", "game"], ["ゲーム（新品）", "game"], ["ゲーム（中古）", "game"],
  ["トレカ", "trading-card"], ["トレカ（新品）", "trading-card"], ["トレカ（中古）", "trading-card"],
  ["ホビー", "hobby"], ["CD", "cd"], ["CD・DVD", "cd"], ["文具", "stationery"],
  ["雑貨", "goods"], ["グッズ", "goods"], ["ガシャポン", "gashapon"], ["book", "book"],
] as const;

describe("sales import master registration", () => {
  it.each(departmentCases)("stores the canonical department key for %s", async (fileDepartment, expectedDepartment) => {
    const deps = new MemoryDeps();
    const csv = smaregiSalesCsv.replaceAll(",本,", `,${fileDepartment},`);

    await importCsv(deps, csv);

    expect(deps.productsData[0]?.department).toBe(expectedDepartment);
  });

  it.each(cases)("registers unknown store and product for $name", async ({ csv, rows, storeName, department, price }) => {
    const deps = new MemoryDeps();
    const result = await importCsv(deps, csv);

    expect(result.inserted).toBe(rows);
    expect(result.rejected).toEqual([]);
    expect(deps.storesData).toHaveLength(1);
    expect(deps.storesData[0]).toMatchObject({ code: "STORE-A", name: storeName });
    expect(deps.storesData[0]?.id).toMatch(/^S-[0-9a-f-]{36}$/);
    expect(deps.productsData).toHaveLength(1);
    expect(deps.productsData[0]).toMatchObject({ code: "4900000000001", jan: "4900000000001", name: "テスト商品", department, condition: null, price });
    expect(deps.productsData[0]?.id).toMatch(/^P-[0-9a-f-]{36}$/);
  });

  it("creates each unknown store code and JAN only once", async () => {
    const deps = new MemoryDeps();
    const csv = smaregiSalesCsv.replaceAll("TX-", "UNIQUE-").replaceAll("STORE-A", "STORE-NEW").replaceAll("4900000000001", "4900000000099");
    const result = await importCsv(deps, csv);

    expect(result.inserted).toBe(2);
    expect(deps.storesData.filter((store) => store.code === "STORE-NEW")).toHaveLength(1);
    expect(deps.productsData.filter((product) => product.jan === "4900000000099")).toHaveLength(1);
  });

  it("records every imported product department on its store without duplication", async () => {
    const deps = new MemoryDeps();
    const secondDepartmentCsv = smaregiSalesCsv
      .replaceAll("TX-", "TX-GAME-")
      .replaceAll(",本,", ",ゲーム,");

    await importCsv(deps, smaregiSalesCsv);
    await importCsv(deps, secondDepartmentCsv);
    await importCsv(deps, secondDepartmentCsv);

    expect(deps.storesData[0]?.departments).toEqual(["book", "game"]);
  });

  it.each([
    {
      name: "only has products from another department",
      catalogue: [{ id: "P-OTHER", name: "別部門商品", code: "4900000000002", jan: "4900000000002", department: "magazine", condition: "used", price: 100, leadTimeDays: 7, safetyStock: 0, targetStock: 0 }],
    },
    {
      name: "has a product from the imported department",
      catalogue: [{ id: "P-SAME", name: "同部門商品", code: "4900000000002", jan: "4900000000002", department: "book", condition: "used", price: 100, leadTimeDays: 7, safetyStock: 0, targetStock: 0 }],
    },
  ])("registers a product condition from the imported department when $name", async ({ catalogue }) => {
    const deps = new MemoryDeps();
    deps.productsData.push(...catalogue);
    const csv = smaregiSalesCsv.replaceAll("4900000000001", "4900000000099");

    await importCsv(deps, csv);

    expect(deps.productsData.find((product) => product.jan === "4900000000099")?.condition).toBe(catalogue[0]?.department === "book" ? "used" : null);
  });

  it("keeps a stored Japanese department name when the imported row uses the same department", async () => {
    const deps = new MemoryDeps();
    deps.storesData.push({ id: "S-001", name: "店舗", code: "STORE-A", departments: ["book"] });
    deps.productsData.push({ id: "P-001", name: "テスト商品", code: "4900000000001", jan: "4900000000001", department: "本・コミック", condition: "new", price: 500, leadTimeDays: 7, safetyStock: 0, targetStock: 0 });

    const result = await importCsv(deps, smaregiSalesCsv);

    expect(result.rejected).toEqual([]);
    expect(deps.productsData[0]?.department).toBe("本・コミック");
  });

  it("inherits condition from an existing product with a Japanese department name", async () => {
    const deps = new MemoryDeps();
    deps.productsData.push({ id: "P-SAME", name: "同部門商品", code: "4900000000002", jan: "4900000000002", department: "本・コミック", condition: "used", price: 100, leadTimeDays: 7, safetyStock: 0, targetStock: 0 });
    const csv = smaregiSalesCsv.replaceAll("4900000000001", "4900000000099");

    await importCsv(deps, csv);

    expect(deps.productsData.find((product) => product.jan === "4900000000099")?.condition).toBe("used");
  });

  it.each(cases)("links a newly registered $name store to the tenant root org unit", async ({ csv }) => {
    const deps = new MemoryDeps("TENANT-1");
    deps.orgUnitsData.push({ id: "OU-ROOT", tenantId: "TENANT-1", parentId: null, name: "会社", kind: "会社" });

    await importCsv(deps, csv);

    expect(deps.storeOrgUnitsData).toEqual([{ storeId: deps.storesData[0]?.id, orgUnitId: "OU-ROOT" }]);
  });

  it("keeps an existing store org unit link unchanged when importing the existing store", async () => {
    const deps = new MemoryDeps("TENANT-1");
    deps.storesData.push({ id: "S-001", name: "店舗", code: "STORE-A", departments: ["book"] });
    deps.storeOrgUnitsData.push({ storeId: "S-001", orgUnitId: "OU-EXISTING" });
    deps.orgUnitsData.push({ id: "OU-ROOT", tenantId: "TENANT-1", parentId: null, name: "会社", kind: "会社" });

    const result = await importCsv(deps, smaregiSalesCsv);

    expect(result.rejected).toEqual([]);
    expect(deps.storeOrgUnitsData).toEqual([{ storeId: "S-001", orgUnitId: "OU-EXISTING" }]);
  });

  it("registers the store and imports its lines without a link when the tenant has no root org unit", async () => {
    const deps = new MemoryDeps("TENANT-1");

    const result = await importCsv(deps, smaregiSalesCsv);

    expect(result.inserted).toBe(2);
    expect(result.rejected).toEqual([]);
    expect(deps.storesData).toHaveLength(1);
    expect(deps.storeOrgUnitsData).toEqual([]);
  });

  it.each([
    ["smaregi sales", smaregiSalesCsv],
    ["smaregi purchase", smaregiPurchaseCsv],
  ])("updates a registered product department and imports the %s line", async (_name, csv) => {
    const deps = new MemoryDeps();
    deps.storesData.push({ id: "S-001", name: "店舗", code: "STORE-A", departments: ["book"] });
    deps.productsData.push({ id: "P-001", name: "テスト商品", code: "4900000000001", jan: "4900000000001", department: "game", condition: "new", price: 500, leadTimeDays: 7, safetyStock: 0, targetStock: 0 });
    const updates: { id: string; department: string }[] = [];
    const products = deps.products as typeof deps.products & { updateDepartment: (id: string, department: string) => Promise<void> };
    products.updateDepartment = async (id, department) => {
      updates.push({ id, department });
      const product = deps.productsData.find((value) => value.id === id);
      if (product) product.department = department;
    };

    const result = await importCsv(deps, csv);

    expect(result.inserted).toBeGreaterThan(0);
    expect(result.rejected).toEqual([]);
    expect(updates).toEqual([{ id: "P-001", department: "book" }]);
  });

  it.each([
    { name: "book on 本・コミック", storedDepartment: "book", fileDepartment: "本・コミック" },
    { name: "book on 本", storedDepartment: "book", fileDepartment: "本" },
    { name: "magazine on 本・コミック", storedDepartment: "magazine", fileDepartment: "本・コミック" },
    { name: "magazine on 本", storedDepartment: "magazine", fileDepartment: "本" },
  ])("keeps the stored department for an existing product when importing $name", async ({ storedDepartment, fileDepartment }) => {
    const deps = new MemoryDeps();
    deps.storesData.push({ id: "S-001", name: "店舗", code: "STORE-A", departments: [storedDepartment] });
    deps.productsData.push({ id: "P-001", name: "テスト商品", code: "4900000000001", jan: "4900000000001", department: storedDepartment, condition: "new", price: 500, leadTimeDays: 7, safetyStock: 0, targetStock: 0 });
    const csv = smaregiSalesCsv.replaceAll(",本,", `,${fileDepartment},`);

    const result = await importCsv(deps, csv);

    expect(result.rejected).toEqual([]);
    expect(deps.productsData[0]?.department).toBe(storedDepartment);
  });

  it("does not blank an existing product department from an empty row department", async () => {
    const deps = new MemoryDeps();
    deps.storesData.push({ id: "S-001", name: "店舗", code: "STORE-A", departments: ["book"] });
    deps.productsData.push({ id: "P-001", name: "テスト商品", code: "4900000000001", jan: "4900000000001", department: "game", condition: "new", price: 500, leadTimeDays: 7, safetyStock: 0, targetStock: 0 });
    const csv = smaregiSalesCsv.replace(",本,2,", ",,2,").replace(",本,1,", ",,1,");

    const result = await importCsv(deps, csv);

    expect(result.rejected).toEqual([]);
    expect(deps.productsData[0]?.department).toBe("game");
  });

  it("reports unchanged invalid-line rejection reasons", async () => {
    const variants = [
      ["non-numeric quantity", smaregiSalesCsv.replace(",2,500,900", ",数量,500,900"), "数量が数値ではありません"],
      ["missing JAN", smaregiSalesCsv.replace(",4900000000001,テスト商品", ",,テスト商品"), "商品コードがありません"],
      ["missing store code", smaregiSalesCsv.replace(",STORE-A,4900000000001", ",,4900000000001"), "店舗コードがありません"],
      ["invalid date", smaregiSalesCsv.replace("2026/12/20 09:30:00", "not-a-date"), "日付が不正です"],
    ] as const;
    for (const [name, csv, reason] of variants) {
      const deps = new MemoryDeps();
      deps.storesData.push({ id: "S-001", name: "店舗", code: "STORE-A", departments: ["book"] });
      deps.productsData.push({ id: "P-001", name: "テスト商品", code: "4900000000001", jan: "4900000000001", department: "book", condition: "new", price: 500, leadTimeDays: 7, safetyStock: 0, targetStock: 0 });
      const result = await importCsv(deps, csv.split("\n").slice(0, 2).join("\n"));
      expect(result.rejected, name).toEqual([{ line: 2, reason }]);
      expect(result.inserted, name).toBe(0);
    }
  });

  it("keeps ForbiddenError as 担当範囲外です", async () => {
    const deps = new MemoryDeps();
    deps.storesData.push({ id: "S-001", name: "店舗", code: "STORE-A", departments: ["book"] });
    deps.productsData.push({ id: "P-001", name: "テスト商品", code: "4900000000001", jan: "4900000000001", department: "book", condition: "new", price: 500, leadTimeDays: 7, safetyStock: 0, targetStock: 0 });
    deps.imports.applyImportLine = async () => { throw new ForbiddenError(); };

    const result = await importCsv(deps, smaregiSalesCsv);

    expect(result.rejected).toEqual([{ line: 2, reason: "担当範囲外です" }, { line: 3, reason: "担当範囲外です" }]);
  });

  it.each(cases)("re-imports $name as duplicates without new masters", async ({ csv, rows }) => {
    const deps = new MemoryDeps();
    const first = await importCsv(deps, csv);
    const stores = deps.storesData.length;
    const products = deps.productsData.length;
    const second = await importCsv(deps, csv);

    expect(first.inserted).toBe(rows);
    expect(second).toMatchObject({ inserted: 0, duplicates: rows, rejected: [] });
    expect(deps.storesData).toHaveLength(stores);
    expect(deps.productsData).toHaveLength(products);
  });

  it("updates a zero-price purchase-first product from a later sales row", async () => {
    const deps = new MemoryDeps();

    await importCsv(deps, smaregiPurchaseCsv);
    await importCsv(deps, smaregiSalesCsv);

    expect(deps.productsData[0]?.price).toBe(500);
  });

  it("does not change a non-zero product price from a sales row", async () => {
    const deps = new MemoryDeps();
    deps.storesData.push({ id: "S-001", name: "店舗", code: "STORE-A", departments: [] });
    deps.productsData.push({ id: "P-001", name: "テスト商品", code: "4900000000001", jan: "4900000000001", department: "book", condition: "new", price: 700, leadTimeDays: 7, safetyStock: 0, targetStock: 0 });

    await importCsv(deps, smaregiSalesCsv);

    expect(deps.productsData[0]?.price).toBe(700);
  });

  it("never sets a product price from a purchase row", async () => {
    const deps = new MemoryDeps();

    await importCsv(deps, smaregiPurchaseCsv);

    expect(deps.productsData[0]?.price).toBe(0);
  });
});
