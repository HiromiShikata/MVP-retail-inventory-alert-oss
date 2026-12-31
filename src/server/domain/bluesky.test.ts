import { describe, expect, it } from "vitest";
import { blueskySearchUrl, blueskyWeekFromHitsTotal, blueskyWeekRange } from "./bluesky";

describe("Bluesky weekly post domain", () => {
  it.each([
    ["2026-12-14", "2026-12-14T00:00:00Z", "2026-12-21T00:00:00Z"],
    ["2026-12-28", "2026-12-28T00:00:00Z", "2027-01-04T00:00:00Z"],
  ])("builds a complete UTC week range for %s", (weekStart, since, until) => {
    expect(blueskyWeekRange(weekStart)).toEqual({ since, until });
  });

  it("builds the search URL with the contract parameter order", () => {
    const url = blueskySearchUrl("PlayStation 5", {
      since: "2026-12-14T00:00:00Z",
      until: "2026-12-21T00:00:00Z",
    });
    const parsed = new URL(url);
    expect(parsed.origin + parsed.pathname).toBe("https://api.bsky.app/xrpc/app.bsky.feed.searchPosts");
    expect(parsed.searchParams.get("q")).toBe("PlayStation 5");
    expect([...parsed.searchParams.keys()]).toEqual(["q", "lang", "limit", "since", "until"]);
    expect(parsed.searchParams.get("lang")).toBe("ja");
    expect(parsed.searchParams.get("limit")).toBe("1");
    expect(parsed.searchParams.has("cursor")).toBe(false);
  });

  it.each([
    [0, { count: 0, capped: false }],
    [54, { count: 54, capped: false }],
    [100, { count: 100, capped: false }],
    [9999, { count: 9999, capped: false }],
    [10000, { count: 10000, capped: true }],
    [12345, { count: 12345, capped: true }],
  ])("maps hitsTotal %s to a weekly count", (hitsTotal, expected) => {
    expect(blueskyWeekFromHitsTotal(hitsTotal)).toEqual(expected);
  });
});
