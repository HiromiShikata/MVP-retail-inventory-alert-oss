import { describe, expect, it } from "vitest";
import { isNetTrendWeekSettled, netTrendChangeRatePercent, netTrendFetchRange, netTrendSearchTerm, netTrendWeekStarts, niceAxisTop, sumDailyViewsByWeek, wikimediaArticleTitle, wikimediaPageviewsUrl } from "./netTrend";

describe("net trend domain", () => {
  it.each([
    ["registered term wins over the product name", "PlayStation 5", "中古 PS5 ソフト・ABC", "PlayStation 5"],
    ["null registered term falls back to the product name", null, "雑誌・週刊ABC", "雑誌・週刊ABC"],
    ["undefined registered term falls back to the product name", undefined, "CD アルバム・XYZ", "CD アルバム・XYZ"],
  ])("chooses the search term: %s", (_label, registeredTerm, productName, expected) => {
    expect(netTrendSearchTerm(registeredTerm, productName)).toBe(expected);
  });

  it("returns the twelve complete UTC weeks before the current week", () => {
    const cases = [
      ["2026-12-21T00:00:00Z", "2026-09-28", "2026-12-14"],
      ["2026-12-20T23:59:59Z", "2026-09-21", "2026-12-07"],
      ["2027-01-01T12:00:00Z", "2026-10-05", "2026-12-21"],
    ];
    for (const [now, first, last] of cases) {
      const weeks = netTrendWeekStarts(new Date(now));
      expect(weeks).toHaveLength(12);
      expect(weeks[0]).toBe(first);
      expect(weeks[11]).toBe(last);
      expect(weeks.every(value => new Date(`${value}T00:00:00Z`).getUTCDay() === 1)).toBe(true);
    }
  });

  it("builds the Wikimedia URL and fetch range exactly", () => {
    const weeks = netTrendWeekStarts(new Date("2026-12-23T08:00:00Z"));
    expect(netTrendFetchRange(weeks)).toEqual({ start: "20260928", end: "20261220" });
    expect(wikimediaArticleTitle("PlayStation 5")).toBe("PlayStation_5");
    expect(wikimediaPageviewsUrl("PlayStation 5 / special", { start: "20260928", end: "20261220" })).toBe("https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/ja.wikipedia/all-access/user/PlayStation_5_%2F_special/daily/20260928/20261220");
  });

  it("sums daily views into Monday weeks, including zero and out-of-range weeks", () => {
    const weeks = ["2026-09-28", "2026-10-05"];
    const cases = [
      { items: [{ timestamp: "2026092800", views: 2 }, { timestamp: "2026100423", views: 3 }, { timestamp: "2026100500", views: 7 }, { timestamp: "2026120100", views: 99 }], expected: [{ weekStart: weeks[0], views: 5 }, { weekStart: weeks[1], views: 7 }] },
      { items: [], expected: [{ weekStart: weeks[0], views: 0 }, { weekStart: weeks[1], views: 0 }] },
    ];
    for (const testCase of cases) expect(sumDailyViewsByWeek(testCase.items, weeks)).toEqual(testCase.expected);
  });

  it("calculates change rates with one-decimal rounding", () => {
    const cases = [
      { weeks: [{ views: 100 }, { views: 110 }], expected: 10 },
      { weeks: [{ views: 1020 }, { views: 920 }], expected: -9.8 },
      { weeks: [{ views: 0 }, { views: 10 }], expected: null },
      { weeks: [{ views: 10 }], expected: null },
    ];
    for (const testCase of cases) expect(netTrendChangeRatePercent(testCase.weeks)).toBe(testCase.expected);
  });

  it("rounds the axis top according to the specified significant step", () => {
    const cases = [[0, 1], [9, 9], [12, 20], [3200, 4000], [6700, 7000], [1000, 1000], [1234567, 2000000]] as const;
    for (const [input, expected] of cases) expect(niceAxisTop(input)).toBe(expected);
  });

  it.each([
    ["2026-12-15T23:59:59Z", false],
    ["2026-12-16T00:00:00Z", true],
    ["2026-12-23T00:00:00Z", true],
  ])("determines whether a weekly row is settled at %s", (fetchedAt, expected) => {
    expect(isNetTrendWeekSettled("2026-12-07", fetchedAt)).toBe(expected);
  });
});
