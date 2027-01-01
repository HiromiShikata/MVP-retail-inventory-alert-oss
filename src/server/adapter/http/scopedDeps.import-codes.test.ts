/** @vitest-environment node */
import { describe, expect, it } from "vitest";
import { MemoryDeps } from "../memory";
import { scopeDeps } from "./scopedDeps";
import { smaregiSalesCsv } from "../../domain/__fixtures__/import/smaregiSales";
import { importSalesAndPurchases } from "../../usecases/salesImport";

const access = {
  user: { id: "user", displayName: "User", roleId: "scoped-admin", roleName: "Scoped admin" },
  permissions: ["data-import", "organization-management"] as const,
  tenantId: "A",
  visibleNodeIds: new Set(["VISIBLE"]),
  placement: { storeNodeIds: new Map([["S-VISIBLE", "VISIBLE"]]), departmentNodeIds: new Map() },
};

const setup = () => {
  const raw = new MemoryDeps("A");
  raw.storesData.length = 0;
  raw.productsData.length = 0;
  raw.orgUnitsData.push(
    { id: "HIDDEN", tenantId: "A", parentId: null, name: "Hidden", kind: "company" },
    { id: "VISIBLE", tenantId: "A", parentId: null, name: "Visible", kind: "company" },
  );
  raw.storesData.push(
    { id: "S-HIDDEN", name: "Hidden store", code: "STORE-HIDDEN", departments: [] },
    { id: "S-VISIBLE", name: "Visible store", code: "STORE-VISIBLE", departments: [] },
  );
  raw.storeOrgUnitsData.push(
    { storeId: "S-HIDDEN", orgUnitId: "HIDDEN" },
    { storeId: "S-VISIBLE", orgUnitId: "VISIBLE" },
  );
  raw.productsData.push({ id: "P-1", name: "Product 1", code: "4900000000001", jan: "4900000000001", department: "book", condition: "new", price: 500, leadTimeDays: 1, safetyStock: 1, targetStock: 1 });
  return { raw, scoped: scopeDeps(raw, access) };
};

describe("scoped import store codes", () => {
  it.each([
    { name: "hidden and visible stores", expected: [{ id: "S-HIDDEN", name: "Hidden store", code: "STORE-HIDDEN" }, { id: "S-VISIBLE", name: "Visible store", code: "STORE-VISIBLE" }] },
  ])("lists the unfiltered codes for $name", async ({ expected }) => {
    const { scoped } = setup();

    await expect(scoped.stores.codesForImport()).resolves.toEqual(expected);
  });

  it("rejects an import for a hidden existing store without registering a duplicate", async () => {
    const { raw, scoped } = setup();
    const storesBeforeImport = raw.storesData.length;
    const csv = smaregiSalesCsv.replace("STORE-A", "STORE-HIDDEN").split("\n").slice(0, 2).join("\n");

    const result = await importSalesAndPurchases(scoped, new TextEncoder().encode(csv), "2026-12-25T00:00:00Z", undefined, true);

    expect(raw.storesData).toHaveLength(storesBeforeImport);
    expect(result.rejected).toEqual([{ line: 2, reason: "担当範囲外です" }]);
  });
});
