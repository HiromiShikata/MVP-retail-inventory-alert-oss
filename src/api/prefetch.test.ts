import { afterEach, describe, expect, it, vi } from "vitest";
import { api, setSelectedTenantId } from "./client";

const jsonResponse = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });

describe("prefetchRead", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    setSelectedTenantId(null);
  });

  it.each([
    { name: "one prefetched read is used by the first read only", reads: 2, expectedFetches: 2 },
    { name: "a read without prefetch fetches once", reads: 1, expectedFetches: 1 },
  ])("$name", async ({ reads, expectedFetches }) => {
    const fetchMock = vi.fn(async () => jsonResponse([]));
    vi.stubGlobal("fetch", fetchMock);
    setSelectedTenantId("T-SAMPLE");
    if (reads === 2) api.prefetch("alerts");
    await api.alerts();
    if (reads === 2) await api.alerts();
    expect(fetchMock).toHaveBeenCalledTimes(expectedFetches);
  });

  it("a mutation drops prefetched reads so the next read is fetched again", async () => {
    const fetchMock = vi.fn<(input: string) => Promise<Response>>(async () => jsonResponse([]));
    vi.stubGlobal("fetch", fetchMock);
    setSelectedTenantId("T-SAMPLE");
    api.prefetch("products");
    await api.updateAlert("A-1", "対応中").catch(() => undefined);
    await api.products();
    expect(fetchMock.mock.calls.map(([path]) => path)).toEqual(["/api/products", "/api/alerts/A-1", "/api/products"]);
  });
});
