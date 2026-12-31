import { describe, expect, it, vi } from "vitest";
import { blueskySearchUrl, blueskyWeekRange } from "../../domain/bluesky";
import { BlueskyPosts } from "./BlueskyPosts";

const weekStart = "2026-12-14";
const expectedUrl = blueskySearchUrl("PlayStation 5", blueskyWeekRange(weekStart));

describe("BlueskyPosts", () => {
  it.each([
    [{ hitsTotal: 54, posts: [{}] }, { count: 54, capped: false }],
    [{ hitsTotal: 10000, posts: [] }, { count: 10000, capped: true }],
    [{ hitsTotal: 100, posts: [{}], cursor: "abc" }, { count: 100, capped: false }],
  ])("maps a successful response", async (body, expected) => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(body), { status: 200 }));
    await expect(new BlueskyPosts(fetcher).fetchWeeklyPostCount("PlayStation 5", weekStart)).resolves.toEqual(expected);
    expect(fetcher).toHaveBeenCalledTimes(1);
    const [request] = fetcher.mock.calls[0];
    expect(String(request)).toBe(expectedUrl);
    const requestUrl = new URL(String(request));
    expect(requestUrl.searchParams.has("cursor")).toBe(false);
    const headers = request instanceof Request ? request.headers : new Headers();
    expect(headers.get("User-Agent")).toBeTruthy();
    expect(headers.get("User-Agent")).not.toContain("@");
  });

  it.each([
    {},
    { hitsTotal: "5" },
    { hitsTotal: -1 },
    null,
  ])("rejects a successful response without a valid hitsTotal: %j", async body => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify(body), { status: 200 }));
    await expect(new BlueskyPosts(fetcher).fetchWeeklyPostCount("term", weekStart)).rejects.toThrow();
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it.each([403, 429, 500])("rejects status %s without retrying", async status => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response("", { status }));
    await expect(new BlueskyPosts(fetcher).fetchWeeklyPostCount("term", weekStart)).rejects.toThrow(String(status));
    expect(fetcher).toHaveBeenCalledTimes(1);
  });

  it("propagates a rejected fetch without retrying", async () => {
    const fetcher = vi.fn<typeof fetch>().mockRejectedValue(new Error("network down"));
    await expect(new BlueskyPosts(fetcher).fetchWeeklyPostCount("term", weekStart)).rejects.toThrow("network down");
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
