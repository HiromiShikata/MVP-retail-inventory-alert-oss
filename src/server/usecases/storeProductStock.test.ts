/** @vitest-environment node */
import { describe, expect, it } from "vitest";
import { MemoryDeps } from "../adapter/memory";
import { getStoreProductStock } from "./storeProductStock";

const product = { id: "P-1", name: "Product", code: "C-1", jan: "J-1", department: "books", condition: "new" as const, price: 100, leadTimeDays: 7, safetyStock: 0, targetStock: 0 };
const depsWithStock = () => {
  const deps = new MemoryDeps();
  deps.storesData.push({ id: "S-1", name: "Store", departments: ["books"] });
  deps.productsData.push(product);
  deps.stocks.push({ storeId: "S-1", productId: "P-1", onHand: 10, inTransit: 2, onOrder: 3, asOf: "2026-12-24" });
  deps.salesData.push({ storeId: "S-1", productId: "P-1", soldOn: "2026-11-26", quantity: 99 }, { storeId: "S-1", productId: "P-1", soldOn: "2026-12-01", quantity: 5 }, { storeId: "S-1", productId: "P-1", soldOn: "2026-12-24", quantity: 2 });
  return deps;
};

describe("getStoreProductStock", () => {
  it("returns the store-product view and counts only the inclusive 28-day sales window", async () => {
    const result = await getStoreProductStock(depsWithStock(), { storeId: "S-1", productId: "P-1", asOf: "2026-12-24" });
    expect(result).toMatchObject({ storeId: "S-1", storeName: "Store", productId: "P-1", productName: "Product", productJan: "J-1", department: "books", condition: "new" });
    expect(result?.stock).toMatchObject({ onHand: 10, inTransit: 2, onOrder: 3, soldLast28Days: 7 });
  });

  it.each([
    { name: "returns null for an unknown product", productId: "P-MISSING", stock: true },
    { name: "returns null when the store-product stock row is absent", productId: "P-1", stock: false },
  ])("$name", async ({ productId, stock }) => {
    const deps = depsWithStock();
    if (!stock) deps.stocks.length = 0;
    await expect(getStoreProductStock(deps, { storeId: "S-1", productId, asOf: "2026-12-24" })).resolves.toBeNull();
  });
});
