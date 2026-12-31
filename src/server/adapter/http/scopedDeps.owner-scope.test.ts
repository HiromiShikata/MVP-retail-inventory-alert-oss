/** @vitest-environment node */
import { describe, expect, it } from "vitest";
import { MemoryDeps } from "../memory";
import { ForbiddenError } from "../../domain/errors";
import { scopeDeps } from "./scopedDeps";
import type { AccessContext } from "../../usecases/accessContext";

const placement = {
  storeNodeIds: new Map([["S-LINKED", "OU-HIDDEN"]]),
  departmentNodeIds: new Map(),
};

const access = (
  roleId: string,
  permissions: AccessContext["permissions"] = [],
): AccessContext => ({
  user: { id: roleId, displayName: roleId, roleId, roleName: roleId },
  permissions,
  tenantId: "T-SAMPLE",
  visibleNodeIds: new Set(),
  placement,
});

const seeded = () => {
  const raw = new MemoryDeps("T-SAMPLE");
  raw.storesData.length = 0;
  raw.storesData.push(
    { id: "S-UNLINKED", name: "Unlinked store", code: "STORE-UNLINKED", departments: ["book"] },
    { id: "S-LINKED", name: "Hidden store", code: "STORE-HIDDEN", departments: ["book"] },
  );
  raw.storeOrgUnitsData.push({ storeId: "S-LINKED", orgUnitId: "OU-HIDDEN" });
  raw.productsData.push({
    id: "P-HIDDEN",
    name: "Hidden product",
    code: "PRODUCT-HIDDEN",
    jan: "JAN-HIDDEN",
    department: "book",
    condition: "new",
    price: 100,
    leadTimeDays: 1,
    safetyStock: 1,
    targetStock: 1,
  });
  raw.stocks.push({
    storeId: "S-LINKED",
    productId: "P-HIDDEN",
    onHand: 1,
    inTransit: 0,
    onOrder: 0,
    asOf: "2026-12-25",
  });
  raw.alertsData.push({
    id: "A-HIDDEN",
    kind: "shortage-risk",
    productId: "P-HIDDEN",
    storeId: "S-LINKED",
    status: "未対応",
    createdAt: "2026-12-25",
  });
  return raw;
};

const importLine = {
  sourceKey: "source-unlinked",
  format: "smaregi-sales" as const,
  importedAt: "2026-12-25T00:00:00Z",
  storeId: "S-UNLINKED",
  productId: "P-HIDDEN",
  date: "2026-12-24",
  kind: "sale" as const,
  quantity: 1,
  orderedOn: null,
};

describe("tenant owner scope", () => {
  it("W1: lists unlinked and unaffiliated linked stores", async () => {
    const scoped = scopeDeps(seeded(), access("owner"));

    const [listed, listedWithOrgUnit] = await Promise.all([
      scoped.stores.list(),
      scoped.stores.listWithOrgUnit!(),
    ]);

    expect(listed.map((store) => store.id)).toEqual(["S-UNLINKED", "S-LINKED"]);
    expect(listedWithOrgUnit.map((store) => store.id)).toEqual(["S-UNLINKED", "S-LINKED"]);
  });

  it("W2: imports a line for an unlinked store", async () => {
    const scoped = scopeDeps(seeded(), access("owner", ["data-import"]));

    await expect(scoped.imports.applyImportLine(importLine)).resolves.toBe("applied");
  });

  it("W3: lists products and alerts from an unaffiliated linked store", async () => {
    const scoped = scopeDeps(seeded(), access("owner"));

    const [products, alerts] = await Promise.all([
      scoped.products.list(),
      scoped.alerts.list("S-LINKED"),
    ]);

    expect(products.map((product) => product.id)).toContain("P-HIDDEN");
    expect(alerts.map((alert) => alert.id)).toContain("A-HIDDEN");
  });

  it("W4: field staff cannot access an unlinked store", async () => {
    const raw = seeded();
    const fieldStaffAccess = {
      ...access("field-staff", ["data-import"]),
      visibleNodeIds: new Set(["OU-HIDDEN"]),
    };
    const scoped = scopeDeps(raw, fieldStaffAccess);

    expect((await scoped.stores.list()).map((store) => store.id)).toEqual(["S-LINKED"]);
    await expect(scoped.imports.applyImportLine(importLine)).rejects.toBeInstanceOf(ForbiddenError);
  });
});
