/** @vitest-environment node */
import { describe, expect, it } from "vitest";
import { MemoryDeps } from "../memory";
import { scopeDeps } from "./scopedDeps";
import { smaregiSalesCsv } from "../../domain/__fixtures__/import/smaregiSales";
import { importSalesAndPurchases } from "../../usecases/salesImport";

const importedAt = "2026-12-25T00:00:00Z";
const importCsv = (deps: ReturnType<typeof scopeDeps>, csv: string) =>
  importSalesAndPurchases(deps, new TextEncoder().encode(csv), importedAt, undefined, true);
const access = (visibleNodeIds: string[], placement: { storeNodeIds: ReadonlyMap<string, string>; departmentNodeIds: ReadonlyMap<string, ReadonlyMap<string, string>> }, roleId = "scoped-admin") => ({
  user: { id: roleId, displayName: roleId, roleId, roleName: roleId },
  permissions: ["data-import"] as const,
  tenantId: "TENANT-1",
  visibleNodeIds: new Set(visibleNodeIds),
  placement,
});

describe("scoped import master registration", () => {
  it("rejects an out-of-scope new store without creating its store or product", async () => {
    const raw = new MemoryDeps("TENANT-1");
    raw.orgUnitsData.push(
      { id: "ROOT", tenantId: "TENANT-1", parentId: null, name: "会社", kind: "company" },
      { id: "VISIBLE", tenantId: "TENANT-1", parentId: "ROOT", name: "担当範囲", kind: "department" },
    );
    const scoped = scopeDeps(raw, access(["VISIBLE"], { storeNodeIds: new Map(), departmentNodeIds: new Map() }));
    const csv = smaregiSalesCsv.split("\n").slice(0, 2).join("\n");

    const result = await importCsv(scoped, csv);

    expect(result.rejected).toEqual([{ line: 2, reason: "担当範囲外です" }]);
    expect(raw.storesData).toEqual([]);
    expect(raw.productsData).toEqual([]);
  });

  it("rejects an out-of-scope existing store and product without changing any master", async () => {
    const raw = new MemoryDeps("TENANT-1");
    raw.storesData.push({ id: "S-HIDDEN", name: "Hidden store", code: "STORE-A", departments: ["book"] });
    raw.productsData.push({ id: "P-HIDDEN", name: "テスト商品", code: "4900000000001", jan: "4900000000001", department: "book", condition: "new", price: 700, leadTimeDays: 7, safetyStock: 0, targetStock: 0 });
    raw.orgUnitsData.push({ id: "HIDDEN", tenantId: "TENANT-1", parentId: null, name: "Hidden", kind: "company" });
    raw.storeOrgUnitsData.push({ storeId: "S-HIDDEN", orgUnitId: "HIDDEN" });
    const scoped = scopeDeps(raw, access(["VISIBLE"], { storeNodeIds: new Map([["S-HIDDEN", "HIDDEN"]]), departmentNodeIds: new Map() }));
    const csv = smaregiSalesCsv.split("\n").slice(0, 2).join("\n");

    const result = await importCsv(scoped, csv);

    expect(result.rejected).toEqual([{ line: 2, reason: "担当範囲外です" }]);
    expect(raw.storesData).toEqual([{ id: "S-HIDDEN", name: "Hidden store", code: "STORE-A", departments: ["book"] }]);
    expect(raw.productsData).toEqual([{ id: "P-HIDDEN", name: "テスト商品", code: "4900000000001", jan: "4900000000001", department: "book", condition: "new", price: 700, leadTimeDays: 7, safetyStock: 0, targetStock: 0 }]);
  });

  it("reuses a tenant JAN even when the product is invisible to the importer", async () => {
    const raw = new MemoryDeps("TENANT-1");
    raw.storesData.push(
      { id: "S-VISIBLE", name: "Visible store", code: "STORE-A", departments: ["book"] },
      { id: "S-HIDDEN", name: "Hidden store", code: "STORE-HIDDEN", departments: ["book"] },
    );
    raw.productsData.push({ id: "P-HIDDEN", name: "テスト商品", code: "4900000000001", jan: "4900000000001", department: "book", condition: "new", price: 700, leadTimeDays: 7, safetyStock: 0, targetStock: 0 });
    raw.storeOrgUnitsData.push({ storeId: "S-HIDDEN", orgUnitId: "HIDDEN" });
    raw.stocks.push({ storeId: "S-HIDDEN", productId: "P-HIDDEN", onHand: 1, inTransit: 0, onOrder: 0, asOf: "2026-12-25" });
    const scoped = scopeDeps(raw, access(["VISIBLE"], { storeNodeIds: new Map([["S-VISIBLE", "VISIBLE"]]), departmentNodeIds: new Map() }));
    const csv = smaregiSalesCsv.split("\n").slice(0, 2).join("\n");

    const result = await importCsv(scoped, csv);

    expect(result.rejected).toEqual([]);
    expect(raw.productsData.filter((product) => product.jan === "4900000000001")).toHaveLength(1);
  });

  it.each([
    { name: "a scoped user", roleId: "scoped-admin", visibleNodeIds: ["ROOT"] },
    { name: "the tenant Owner", roleId: "owner", visibleNodeIds: [] },
  ])("registers new masters for $name", async ({ roleId, visibleNodeIds }) => {
    const raw = new MemoryDeps("TENANT-1");
    raw.orgUnitsData.push({ id: "ROOT", tenantId: "TENANT-1", parentId: null, name: "会社", kind: "company" });
    const scoped = scopeDeps(raw, access(visibleNodeIds, { storeNodeIds: new Map(), departmentNodeIds: new Map() }, roleId));
    const csv = smaregiSalesCsv.split("\n").slice(0, 2).join("\n");

    const result = await importCsv(scoped, csv);

    expect(result.rejected).toEqual([]);
    expect(raw.storesData).toHaveLength(1);
    expect(raw.productsData).toHaveLength(1);
  });

  it("rejects moving an existing product into an out-of-scope department without changing department or price", async () => {
    const raw = new MemoryDeps("TENANT-1");
    raw.storesData.push({ id: "S-VISIBLE", name: "Visible store", code: "STORE-A", departments: ["book"] });
    raw.productsData.push({ id: "P-1", name: "テスト商品", code: "4900000000001", jan: "4900000000001", department: "book", condition: "new", price: 700, leadTimeDays: 7, safetyStock: 0, targetStock: 0 });
    raw.stocks.push({ storeId: "S-VISIBLE", productId: "P-1", onHand: 1, inTransit: 0, onOrder: 0, asOf: "2026-12-25" });
    const scoped = scopeDeps(raw, access(["VISIBLE"], {
      storeNodeIds: new Map(),
      departmentNodeIds: new Map([["S-VISIBLE", new Map([["book", "VISIBLE"], ["game", "HIDDEN"]])]]),
    }));
    const csv = smaregiSalesCsv.split("\n").slice(0, 2).join("\n").replace(",本,", ",ゲーム,");

    const result = await importCsv(scoped, csv);

    expect(result.rejected).toEqual([{ line: 2, reason: "担当範囲外です" }]);
    expect(raw.productsData[0]).toMatchObject({ department: "book", price: 700 });
  });

  it("allows a scoped product when its stored Japanese department matches the imported key", async () => {
    const raw = new MemoryDeps("TENANT-1");
    raw.storesData.push({ id: "S-VISIBLE", name: "Visible store", code: "STORE-A", departments: ["book"] });
    raw.productsData.push({ id: "P-1", name: "テスト商品", code: "4900000000001", jan: "4900000000001", department: "本・コミック", condition: "new", price: 700, leadTimeDays: 7, safetyStock: 0, targetStock: 0 });
    raw.stocks.push({ storeId: "S-VISIBLE", productId: "P-1", onHand: 1, inTransit: 0, onOrder: 0, asOf: "2026-12-25" });
    const scoped = scopeDeps(raw, access(["VISIBLE"], {
      storeNodeIds: new Map(),
      departmentNodeIds: new Map([["S-VISIBLE", new Map([["book", "VISIBLE"]])]]),
    }));
    const csv = smaregiSalesCsv.split("\n").slice(0, 2).join("\n");

    const result = await importCsv(scoped, csv);

    expect(result.rejected).toEqual([]);
    expect(result.inserted).toBe(1);
    expect(raw.productsData[0]).toMatchObject({ department: "本・コミック", condition: "new" });
  });
});
