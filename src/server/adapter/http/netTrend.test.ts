/** @vitest-environment node */
import { describe, expect, it } from "vitest";
import { handleApi } from "./router";
import { scopeDeps } from "./scopedDeps";
import { MemoryDeps } from "../memory";
import type { AccessContext } from "../../usecases/accessContext";

const request = (path: string, init?: RequestInit) => new Request(`https://test.local${path}`, init);
const body = (term: unknown) => ({ method: "PUT", body: JSON.stringify({ term }), headers: { "content-type": "application/json" } });
const access = (permissions: AccessContext["permissions"] = [ "data-import"]): AccessContext => ({ user: { id: "u", displayName: "User", roleId: "r", roleName: "Role" }, permissions, tenantId: "A", visibleNodeIds: new Set(["X"]), placement: { storeNodeIds: new Map([["S", "X"]]), departmentNodeIds: new Map() } });

describe("net trend HTTP boundary", () => {
  it.each([["  PlayStation 5 ", "PlayStation 5"], ["   ", null], [null, null]])("normalizes term %j", async (input, expected) => {
    const deps = scopeDeps(new MemoryDeps("A"), access());
    deps.products.updateNetTrendTerm = async (_id: string, term: string | null) => ({ id: "P-001", name: "Product", code: "C", jan: "J", department: "book", condition: "new", price: 1, leadTimeDays: 1, safetyStock: 1, targetStock: 1, netTrendTerm: term });
    const response = await handleApi(request("/api/products/P-001/net-trend-term", body(input)), deps);
    expect(response.status).toBe(200); expect((await response.json()).netTrendTerm).toBe(expected);
  });
  it.each(["x".repeat(101), 123])("rejects invalid term %j with 400", async input => {
    const response = await handleApi(request("/api/products/P-001/net-trend-term", body(input)), scopeDeps(new MemoryDeps("A"), access())); expect(response.status).toBe(400); expect(await response.json()).toEqual(expect.objectContaining({ error: expect.any(String) }));
  });
  it("returns the net trend view, 404 for unknown products, and product on PUT", async () => {
    const memory = new MemoryDeps("A");
    memory.pageviews.fetchDailyViews = async () => ({ kind: "articleNotFound" });
    memory.bluesky.fetchWeeklyPostCount = async () => ({ count: 0, capped: false });
    const deps = scopeDeps(memory, access());
    const found = await handleApi(request("/api/products/P-001/net-trend"), deps); expect(found.status).toBe(200); expect(await found.json()).toEqual(expect.objectContaining({ state: expect.any(String) }));
    expect((await handleApi(request("/api/products/unknown/net-trend"), deps)).status).toBe(404);
    expect((await handleApi(request("/api/products/P-001/net-trend-term", body(null)), deps)).status).toBe(200);
  });
  it("decodes an encoded product id before looking up net trend", async () => {
    const rawId = "T-SAMPLE-SHOP-sample department ";
    const memory = new MemoryDeps("A");
    memory.productsData[0]!.id = rawId;
    Object.assign(memory.products, {
      getNetTrend: async (id: string) => id === rawId ? { state: "noValues", term: "D.I.Y." } : undefined,
    });
    const response = await handleApi(
      request(`/api/products/${encodeURIComponent(rawId)}/net-trend`),
      memory,
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ state: "noValues", term: "D.I.Y." });
  });
  it("returns 400 for a product id with invalid percent-encoding", async () => {
    const response = await handleApi(request("/api/products/%E0/net-trend"), scopeDeps(new MemoryDeps("A"), access()));
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Invalid resource id" });
  });
  it("enforces write permission and product scope", async () => {
    const noWrite = scopeDeps(new MemoryDeps("A"), access([])); expect((await handleApi(request("/api/products/P-001/net-trend-term", body("term")), noWrite)).status).toBe(403);
    const outOfScope = scopeDeps(new MemoryDeps("A"), { ...access(), visibleNodeIds: new Set(["other"]) }); expect((await handleApi(request("/api/products/P-001/net-trend"), outOfScope)).status).toBe(403); expect((await handleApi(request("/api/products/P-001/net-trend-term", body("term")), outOfScope)).status).toBe(403);
  });
});
