/** @vitest-environment node */
import { describe, expect, it } from "vitest";
import { MemoryDeps } from "../memory";
import { scopeDeps } from "./scopedDeps";
import { smaregiSalesCsv } from "../../domain/__fixtures__/import/smaregiSales";
import { importSalesAndPurchases } from "../../usecases/salesImport";

describe("data-import-only access for unknown stores", () => {
  it("registers and links an unknown store to the tenant root", async () => {
    const raw = new MemoryDeps("A");
    raw.storesData.length = 0;
    raw.productsData.length = 0;
    raw.orgUnitsData.push({ id: "ROOT", tenantId: "A", parentId: null, name: "Root", kind: "company" });
    const scoped = scopeDeps(raw, {
      user: { id: "user", displayName: "User", roleId: "scoped-admin", roleName: "Scoped admin" },
      permissions: ["data-import"],
      tenantId: "A",
      visibleNodeIds: new Set(["ROOT"]),
      placement: { storeNodeIds: new Map(), departmentNodeIds: new Map() },
    });

    const result = await importSalesAndPurchases(scoped, new TextEncoder().encode(smaregiSalesCsv), "2026-12-25T00:00:00Z", undefined, true);

    expect(result.rejected).toEqual([]);
    expect(raw.storesData).toHaveLength(1);
    expect(raw.storeOrgUnitsData).toEqual([{ storeId: raw.storesData[0]?.id, orgUnitId: "ROOT" }]);
  });
});
