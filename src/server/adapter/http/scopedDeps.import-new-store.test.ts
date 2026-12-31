/** @vitest-environment node */
import { describe, expect, it } from "vitest";
import { MemoryDeps } from "../memory";
import { scopeDeps } from "./scopedDeps";
import { ForbiddenError } from "../../domain/errors";
import type { Placement } from "../../domain/placement";

const product = {
  id: "P-1",
  name: "Product 1",
  code: "C-1",
  jan: "J-1",
  department: "book",
  condition: "new",
  price: 100,
  leadTimeDays: 1,
  safetyStock: 1,
  targetStock: 1,
} as const;

const input = (storeId: string, sourceKey: string) => ({
  sourceKey,
  format: "smaregi-sales" as const,
  importedAt: "2026-12-25T00:00:00Z",
  storeId,
  productId: product.id,
  date: "2026-12-24",
  kind: "sale" as const,
  quantity: 1,
  orderedOn: null,
});

type Scenario = {
  name: string;
  visibleNodeIds: string[];
  placement: Placement;
  storeOrgUnitId?: string;
  expected: "applied" | "forbidden";
};

const scenarios: Scenario[] = [
  {
    name: "allows a newly registered store linked to the visible tenant root",
    visibleNodeIds: ["ROOT"],
    placement: { storeNodeIds: new Map(), departmentNodeIds: new Map() },
    storeOrgUnitId: "ROOT",
    expected: "applied",
  },
  {
    name: "forbids a newly registered store linked to a hidden org unit",
    visibleNodeIds: ["ROOT"],
    placement: { storeNodeIds: new Map(), departmentNodeIds: new Map() },
    storeOrgUnitId: "HIDDEN",
    expected: "forbidden",
  },
  {
    name: "forbids a newly registered store without an org unit link",
    visibleNodeIds: ["ROOT"],
    placement: { storeNodeIds: new Map(), departmentNodeIds: new Map() },
    expected: "forbidden",
  },
  {
    name: "allows an existing placed store with a visible placement node",
    visibleNodeIds: ["VISIBLE"],
    placement: { storeNodeIds: new Map([["S-PLACED", "VISIBLE"]]), departmentNodeIds: new Map() },
    expected: "applied",
  },
  {
    name: "forbids an existing placed store with a hidden placement node",
    visibleNodeIds: ["VISIBLE"],
    placement: { storeNodeIds: new Map([["S-PLACED", "HIDDEN"]]), departmentNodeIds: new Map() },
    expected: "forbidden",
  },
];

describe("scoped import access for registered stores", () => {
  it.each(scenarios)("$name", async ({ visibleNodeIds, placement, storeOrgUnitId, expected }) => {
    const raw = new MemoryDeps("A");
    raw.storesData.length = 0;
    const storeId = placement.storeNodeIds.has("S-PLACED") ? "S-PLACED" : "S-IMPORTED";
    if (placement.storeNodeIds.has("S-PLACED")) {
      raw.storesData.push({ id: storeId, name: "Imported store", code: "STORE-IMPORTED", departments: [] });
    }
    raw.productsData.push(product);
    raw.orgUnitsData.push(
      { id: "ROOT", tenantId: "A", parentId: null, name: "Root", kind: "company" },
      { id: "HIDDEN", tenantId: "A", parentId: null, name: "Hidden", kind: "company" },
    );
    const scoped = scopeDeps(raw, {
      user: { id: "user", displayName: "User", roleId: "scoped-admin", roleName: "Scoped admin" },
      permissions: ["data-import", "organization-management"],
      tenantId: "A",
      visibleNodeIds: new Set(visibleNodeIds),
      placement,
    });
    if (!placement.storeNodeIds.has("S-PLACED")) {
      await scoped.stores.create({ id: storeId, name: "Imported store", code: "STORE-IMPORTED" });
      if (storeOrgUnitId) raw.storeOrgUnitsData.push({ storeId, orgUnitId: storeOrgUnitId });
    }

    const result = scoped.imports.applyImportLine(input(storeId, `source-${storeId}`));
    if (expected === "applied") {
      await expect(result).resolves.toBe("applied");
      expect(raw.importedLinesData).toEqual([
        { sourceKey: `source-${storeId}`, format: "smaregi-sales", importedAt: "2026-12-25T00:00:00Z" },
      ]);
    } else {
      await expect(result).rejects.toBeInstanceOf(ForbiddenError);
      expect(raw.importedLinesData).toEqual([]);
    }
  });
});
