/** @vitest-environment node */
import { describe, expect, it } from "vitest";
import { MemoryDeps } from "../memory";
import { scopeDeps } from "./scopedDeps";
import { ForbiddenError } from "../../domain/errors";

const access = (permissions: readonly string[]) => ({
  user: { id: "user", displayName: "User", roleId: "scoped-admin", roleName: "Scoped admin" },
  permissions,
  tenantId: "A",
  visibleNodeIds: new Set(["VISIBLE"]),
  placement: { storeNodeIds: new Map([["S-VISIBLE", "VISIBLE"]]), departmentNodeIds: new Map() },
});

const setup = () => {
  const raw = new MemoryDeps("A");
  raw.storesData.length = 0;
  raw.productsData.length = 0;
  raw.storesData.push(
    { id: "S-HIDDEN", name: "Hidden store", code: "STORE-HIDDEN", departments: [] },
    { id: "S-VISIBLE", name: "Visible store", code: "STORE-VISIBLE", departments: [] },
  );
  raw.productsData.push(
    { id: "P-ZERO", name: "Zero price", code: "C-ZERO", jan: "J-ZERO", department: "book", condition: "new", price: 0, leadTimeDays: 1, safetyStock: 1, targetStock: 1 },
    { id: "P-150", name: "Priced product", code: "C-150", jan: "J-150", department: "book", condition: "new", price: 150, leadTimeDays: 1, safetyStock: 1, targetStock: 1 },
  );
  raw.stocks.push(
    { storeId: "S-VISIBLE", productId: "P-ZERO", onHand: 1, inTransit: 0, onOrder: 0, asOf: "2026-12-25" },
    { storeId: "S-VISIBLE", productId: "P-150", onHand: 1, inTransit: 0, onOrder: 0, asOf: "2026-12-25" },
  );
  return raw;
};

describe("scoped import and price permissions", () => {
  it("allows price-change-only access to update an in-scope product price", async () => {
    const raw = setup();
    const scoped = scopeDeps(raw, access(["price-change"]));

    await expect(scoped.products.updatePrice("P-150", 200)).resolves.toMatchObject({ id: "P-150", price: 200 });
  });

  it("rejects data-import-only access from updating a product price", async () => {
    const raw = setup();
    const scoped = scopeDeps(raw, access(["data-import"]));

    await expect(scoped.products.updatePrice("P-150", 200)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("fills only missing prices for data-import-only access", async () => {
    const raw = setup();
    const scoped = scopeDeps(raw, access(["data-import"]));
    const products = scoped.products as typeof scoped.products & { fillMissingPrice(id: string, price: number): Promise<void> };

    await products.fillMissingPrice("P-ZERO", 100);

    expect(raw.productsData.find(({ id }) => id === "P-ZERO")?.price).toBe(100);
    expect(raw.productsData.find(({ id }) => id === "P-150")?.price).toBe(150);
  });

  it("rejects price-change-only access from filling a missing price", async () => {
    const raw = setup();
    const scoped = scopeDeps(raw, access(["price-change"]));
    const products = scoped.products as typeof scoped.products & { fillMissingPrice(id: string, price: number): Promise<void> };

    await expect(products.fillMissingPrice("P-ZERO", 100)).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("lists all stores for data import and rejects field staff", async () => {
    const raw = setup();
    const importer = scopeDeps(raw, access(["data-import"]));
    const importerStores = importer.stores as typeof importer.stores & { codesForImport(): Promise<{ id: string; name: string; code: string | null }[]> };
    const fieldStaff = scopeDeps(raw, access([]));
    const fieldStaffStores = fieldStaff.stores as typeof fieldStaff.stores & { codesForImport(): Promise<unknown> };

    await expect(importerStores.codesForImport()).resolves.toEqual([
      { id: "S-HIDDEN", name: "Hidden store", code: "STORE-HIDDEN" },
      { id: "S-VISIBLE", name: "Visible store", code: "STORE-VISIBLE" },
    ]);
    await expect(fieldStaffStores.codesForImport()).rejects.toBeInstanceOf(ForbiddenError);
  });

  it("keeps codes scoped for a data-import-only user", async () => {
    const raw = setup();
    const scoped = scopeDeps(raw, access(["data-import"]));

    await expect(scoped.stores.codes()).resolves.toEqual([
      { id: "S-VISIBLE", name: "Visible store", code: "STORE-VISIBLE" },
    ]);
  });
});
