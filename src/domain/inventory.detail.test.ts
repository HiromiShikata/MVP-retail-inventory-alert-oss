import { describe, expect, it } from "vitest";
import { deriveStoreInventoryRows, deriveTransferProposal, safetyStock } from "./inventory";
import type { Product, Store } from "./entities";
const stores: Store[] = [{ id: "S-1", name: "甲店", departments: ["book"] }, { id: "S-2", name: "乙店", departments: ["book"] }];
const product: Product = { id: "P", name: "本", code: "C", jan: "9780000000000", department: "book", condition: "new", price: 1, stock: 10, storeId: "S-1", tradeTerm: "買切", monthlySales: [365], leadTimeDays: 4, storeInventory: [{ storeId: "S-1", stock: 20, dailySales: 1, inTransit: 0, onOrder: 0, targetStock: 10 }, { storeId: "S-2", stock: 2, dailySales: 0, inTransit: 0, onOrder: 0, targetStock: 10 }] };
describe("product inventory derivation", () => { it("derives safety stock from average sales and lead time", () => expect(safetyStock(product.monthlySales, 4)).toBe(4)); it("derives eligible store rows", () => expect(deriveStoreInventoryRows(product, stores).map((row) => row.stock)).toEqual([20, 2])); it("derives a transfer proposal from surplus and shortage", () => expect(deriveTransferProposal(deriveStoreInventoryRows(product, stores))).toEqual({ fromStore: "甲店", toStore: "乙店", quantity: 8 })); });

describe("products without store inventory", () => { it("has no store rows or transfer proposal", () => { const withoutStores = { ...product, storeInventory: undefined }; expect(deriveStoreInventoryRows(withoutStores, stores)).toEqual([]); expect(deriveTransferProposal(deriveStoreInventoryRows(withoutStores, stores))).toBeNull(); }); });
