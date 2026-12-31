/** @vitest-environment node */
import { describe, expect, it } from "vitest";
import { MemoryDeps } from "../memory";
import { handleApi } from "./router";
import { scopeDeps } from "./scopedDeps";
import type { AccessContext } from "../../usecases/accessContext";

const request = (path: string) => new Request(`https://test.local${path}`);
const product = { id: "P-1", name: "Product", code: "C-1", jan: "J-1", department: "books", condition: "new" as const, price: 100, leadTimeDays: 7, safetyStock: 0, targetStock: 0 };
const seeded = () => { const deps = new MemoryDeps("T-SAMPLE"); deps.storesData.push({ id: "S-1", name: "Store", departments: ["books"] }); deps.productsData.push(product); deps.stocks.push({ storeId: "S-1", productId: "P-1", onHand: 10, inTransit: 2, onOrder: 3, asOf: "2026-12-24" }); return deps; };
const access = (visibleNodeIds: Set<string>): AccessContext => ({ user: { id: "user", displayName: "User", roleId: "scoped-admin", roleName: "Scoped admin" }, permissions: [], tenantId: "T-SAMPLE", visibleNodeIds, placement: { storeNodeIds: new Map([["S-1", "NODE-1"]]), departmentNodeIds: new Map([["S-1", new Map([["books", "NODE-1-BOOKS"]])]]) } });

describe("GET /api/stores/:storeId/products/:productId/stock", () => {
  it("returns the stock view and keeps the existing store route distinct", async () => {
    const deps = seeded();
    const response = await handleApi(request("/api/stores/S-1/products/P-1/stock"), deps);
    expect(response.status).toBe(200);
    const body = await response.json() as Record<string, unknown> & { stock: Record<string, unknown> };
    expect(body).toMatchObject({ storeId: "S-1", productId: "P-1", storeName: "Store", productName: "Product" });
    expect(body.asOf).toEqual(expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/));
    expect(body.stock).toMatchObject({ onHand: 10, judgement: { kind: expect.any(String) } });
    expect((await handleApi(request("/api/stores/S-1"), deps)).status).toBe(200);
  });

  it("returns 404 for an unknown product", async () => {
    expect((await handleApi(request("/api/stores/S-1/products/P-MISSING/stock"), seeded())).status).toBe(404);
  });

  it("returns 403 when a scoped caller cannot see the store-product pair", async () => {
    const deps = scopeDeps(seeded(), access(new Set(["OTHER"]))) ;
    expect((await handleApi(request("/api/stores/S-1/products/P-1/stock"), deps)).status).toBe(403);
  });
});
