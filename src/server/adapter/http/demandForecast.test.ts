/** @vitest-environment node */
import { describe, expect, it } from "vitest";
import { handleApi } from "./router";
import { scopeDeps } from "./scopedDeps";
import { MemoryDeps } from "../memory";
import type { AccessContext } from "../../usecases/accessContext";

const request = (path: string) => new Request(`https://test.local${path}`);
const handle = (path: string, deps: ReturnType<typeof scopeDeps>) => handleApi(request(path), deps, () => new Date(), true, false, true);
const access = (permissions: AccessContext["permissions"] = ["data-import"]): AccessContext => ({ user: { id: "u", displayName: "User", roleId: "r", roleName: "Role" }, permissions, tenantId: "A", visibleNodeIds: new Set(["X"]), placement: { storeNodeIds: new Map([["S", "X"]]), departmentNodeIds: new Map() } });

describe("demand forecast HTTP boundary", () => {
  it("returns the product demand forecast and 404 for an unknown product", async () => {
    const deps = scopeDeps(new MemoryDeps("A"), access());
    const found = await handle("/api/products/P-001/demand-forecast", deps);
    expect(found.status).toBe(200);
    expect(await found.json()).toEqual({ trend: { state: "noTerm" }, forecast: { annualDaily: 0, regularDaily: 0, saleWeeksUnpriced: false, correction: { state: "noData" }, correctedDaily: 0 } });
    expect((await handle("/api/products/unknown/demand-forecast", deps)).status).toBe(404);
  });

  it("returns the same not-found result as a product read for an out-of-scope product", async () => {
    const deps = scopeDeps(new MemoryDeps("A"), { ...access(), visibleNodeIds: new Set(["other"]) });
    const product = await handleApi(request("/api/products/P-001"), deps);
    const forecast = await handle("/api/products/P-001/demand-forecast", deps);
    expect(forecast.status).toBe(product.status);
    expect(await forecast.json()).toEqual(await product.json());
  });

  it("uses the selected as-of date for demand values", async () => {
    const memory = new MemoryDeps("A");
    memory.salesData.push(
      { storeId: "S", productId: "P-001", soldOn: "2026-12-20", quantity: 2 },
      { storeId: "S", productId: "P-001", soldOn: "2026-12-25", quantity: 8 },
    );
    const deps = scopeDeps(memory, access());
    const before = await handle("/api/products/P-001/demand-forecast?asOf=2026-12-20", deps);
    const after = await handle("/api/products/P-001/demand-forecast?asOf=2026-12-25", deps);
    expect((await before.json()).forecast.annualDaily).not.toBe((await after.json()).forecast.annualDaily);
  });
});
