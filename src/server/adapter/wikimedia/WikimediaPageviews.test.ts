import { describe, expect, it, vi } from "vitest";
import { WikimediaPageviews } from "./WikimediaPageviews";

describe("WikimediaPageviews", () => {
  it.each([
    [200, { kind: "found", items: [{ timestamp: "2026092800", views: 3 }] }],
    [404, { kind: "articleNotFound" }],
  ])("maps HTTP %s", async (status, expected) => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ items: [{ timestamp: "2026092800", views: 3 }] }), { status }));
    await expect(new WikimediaPageviews(fetcher).fetchDailyViews("PlayStation 5", { start: "20260928", end: "20261220" })).resolves.toEqual(expected);
    expect(fetcher.mock.calls[0][1]).toEqual(expect.objectContaining({ headers: expect.objectContaining({ "User-Agent": expect.stringContaining("retail-inventory-alert-prototype/1.0") }) }));
    expect((fetcher.mock.calls[0][1] as RequestInit).headers).not.toEqual(expect.objectContaining({ "User-Agent": expect.stringContaining("@") }));
  });

  it.each([429, 500])("throws on HTTP %s", async status => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status }));
    await expect(new WikimediaPageviews(fetcher).fetchDailyViews("term", { start: "20260928", end: "20261220" })).rejects.toThrow(String(status));
  });

  it("propagates rejected fetches", async () => {
    const fetcher = vi.fn<typeof fetch>().mockRejectedValue(new Error("network down"));
    await expect(new WikimediaPageviews(fetcher).fetchDailyViews("term", { start: "20260928", end: "20261220" })).rejects.toThrow("network down");
  });
});
