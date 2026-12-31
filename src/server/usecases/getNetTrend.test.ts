import { describe, expect, it, vi } from "vitest";
import { getProductNetTrend, netTrendRepositoryAt } from "./getNetTrend";
import type { Product } from "../domain/types";
import { netTrendWeekStarts } from "../domain/netTrend";

const now = new Date("2026-12-23T08:00:00Z");
const weekStarts = netTrendWeekStarts(now);
const settledFetchedAt = "2026-12-23T08:00:00.000Z";
const unsettledFetchedAt = "2026-12-22T23:59:59.000Z";
const weeks = weekStarts.map((weekStart, index) => ({ weekStart, views: index + 1, fetchedAt: settledFetchedAt }));
const posts = weekStarts.map((weekStart, index) => ({ weekStart, count: index + 10, capped: index === 4, fetchedAt: settledFetchedAt }));
type WeeklyViews = { weekStart: string; views: number; fetchedAt: string };
type BlueskyWeekly = { weekStart: string; count: number; capped: boolean; fetchedAt: string };
const product = (netTrendTerm: string | null): Product => ({ id: "P-001", name: "Product", code: "C", jan: "J", department: "book", condition: "new", price: 100, leadTimeDays: 1, safetyStock: 1, targetStock: 1, netTrendTerm });

const setup = (term: string | null, cachedWeeks: WeeklyViews[] = [], cachedPosts: BlueskyWeekly[] = [], check: { articleFound: boolean; checkedAt: string } | null = null) => {
  const listWeekly = vi.fn().mockResolvedValue(cachedWeeks);
  const listBlueskyWeekly = vi.fn().mockResolvedValue(cachedPosts);
  const saveWeekly = vi.fn().mockResolvedValue(undefined);
  const saveBlueskyWeekly = vi.fn().mockResolvedValue(undefined);
  const getArticleCheck = vi.fn().mockResolvedValue(check);
  const saveArticleCheck = vi.fn().mockResolvedValue(undefined);
  const fetchDailyViews = vi.fn().mockResolvedValue({ kind: "found", items: [] });
  const fetchWeeklyPostCount = vi.fn().mockResolvedValue({ count: 10, capped: false });
  const deps = { products: { get: vi.fn().mockResolvedValue(product(term)) }, netTrend: { listWeekly, saveWeekly, getArticleCheck, saveArticleCheck, listBlueskyWeekly, saveBlueskyWeekly }, pageviews: { fetchDailyViews }, bluesky: { fetchWeeklyPostCount }, now: () => now } as Parameters<typeof getProductNetTrend>[0];
  return { deps, listWeekly, listBlueskyWeekly, saveWeekly, saveBlueskyWeekly, getArticleCheck, saveArticleCheck, fetchDailyViews, fetchWeeklyPostCount };
};

describe("getProductNetTrend", () => {
  it("searches with the product name when no term is registered, and keys the caches by that name", async () => {
    const testCase = setup(null);
    testCase.fetchDailyViews.mockResolvedValue({ kind: "found", items: [{ timestamp: "2026121400", views: 30 }] });
    await expect(getProductNetTrend(testCase.deps, "P-001")).resolves.toMatchObject({ state: "ok", term: "Product" });
    expect(testCase.fetchDailyViews.mock.calls[0][0]).toBe("Product");
    expect(testCase.fetchWeeklyPostCount.mock.calls[0][0]).toBe("Product");
    expect(testCase.listWeekly).toHaveBeenCalledWith("P-001", "Product", weekStarts);
    expect(testCase.listBlueskyWeekly).toHaveBeenCalledWith("P-001", "Product", weekStarts);
  });

  it("returns noValues when no source has a non-zero value for the term", async () => {
    const testCase = setup("term");
    testCase.fetchDailyViews.mockResolvedValue({ kind: "found", items: [] });
    testCase.fetchWeeklyPostCount.mockResolvedValue({ count: 0, capped: false });
    await expect(getProductNetTrend(testCase.deps, "P-001")).resolves.toEqual({ state: "noValues", term: "term" });
  });

  it("keeps Wikipedia weeks null and still shows Bluesky when the article is not found", async () => {
    const testCase = setup("term");
    testCase.fetchDailyViews.mockResolvedValue({ kind: "articleNotFound" });
    const result = await getProductNetTrend(testCase.deps, "P-001");
    expect(result).toMatchObject({ state: "ok", term: "term", weeks: null, changeRatePercent: null });
    expect(testCase.fetchWeeklyPostCount).toHaveBeenCalledTimes(weekStarts.length);
    expect(testCase.saveBlueskyWeekly).toHaveBeenCalledTimes(1);
  });

  it("returns noValues when the article is not found and every Bluesky week is zero", async () => {
    const testCase = setup("term");
    testCase.fetchDailyViews.mockResolvedValue({ kind: "articleNotFound" });
    testCase.fetchWeeklyPostCount.mockResolvedValue({ count: 0, capped: false });
    await expect(getProductNetTrend(testCase.deps, "P-001")).resolves.toEqual({ state: "noValues", term: "term" });
  });

  it("returns ok from complete Wikipedia and Bluesky caches without fetching", async () => {
    const testCase = setup("PlayStation 5", weeks, posts);
    await expect(getProductNetTrend(testCase.deps, "P-001")).resolves.toEqual({ state: "ok", term: "PlayStation 5", weeks: weeks.map(week => Object.fromEntries(Object.entries(week).filter(([key]) => key !== "fetchedAt"))), posts: posts.map(post => Object.fromEntries(Object.entries(post).filter(([key]) => key !== "fetchedAt"))), changeRatePercent: 9.1 });
    expect(testCase.fetchDailyViews).not.toHaveBeenCalled();
    expect(testCase.fetchWeeklyPostCount).not.toHaveBeenCalled();
  });

  it("fetches a Wikipedia cache miss and saves the computed rows", async () => {
    const testCase = setup("PlayStation 5", weeks.slice(0, 3), posts);
    testCase.fetchDailyViews.mockResolvedValue({ kind: "found", items: [{ timestamp: "2026121400", views: 30 }] });
    const result = await getProductNetTrend(testCase.deps, "P-001");
    expect(testCase.fetchDailyViews).toHaveBeenCalledTimes(1);
    expect(testCase.fetchDailyViews.mock.calls[0][1]).toEqual({ start: "20260928", end: "20261220" });
    expect(testCase.saveWeekly).toHaveBeenCalled();
    expect(result).toMatchObject({ state: "ok", term: "PlayStation 5" });
  });

  it("refetches Wikipedia when the latest cached week is unsettled", async () => {
    const cachedWeeks = weeks.map((week, index) => index === weeks.length - 1 ? { ...week, fetchedAt: unsettledFetchedAt } : week);
    const testCase = setup("term", cachedWeeks, posts);
    testCase.fetchDailyViews.mockResolvedValue({ kind: "found", items: [] });
    await expect(getProductNetTrend(testCase.deps, "P-001")).resolves.toMatchObject({ state: "ok" });
    expect(testCase.fetchDailyViews).toHaveBeenCalledTimes(1);
    expect(testCase.fetchDailyViews.mock.calls[0][1]).toEqual({ start: "20260928", end: "20261220" });
    expect(testCase.saveWeekly).toHaveBeenCalledTimes(1);
    expect(testCase.saveWeekly.mock.calls[0][2]).toHaveLength(12);
  });

  it.each([[new Date("2026-12-22T08:00:00Z"), false], [new Date("2026-12-20T07:59:59Z"), true]])("uses a negative article cache only within 24 hours", async (checkedAt, shouldFetch) => {
    const testCase = setup("term", [], [], { articleFound: false, checkedAt: checkedAt.toISOString() });
    testCase.fetchDailyViews.mockResolvedValue({ kind: "articleNotFound" });
    await expect(getProductNetTrend(testCase.deps, "P-001")).resolves.toMatchObject({ state: "ok", weeks: null });
    expect(testCase.fetchDailyViews).toHaveBeenCalledTimes(shouldFetch ? 1 : 0);
    expect(testCase.fetchWeeklyPostCount).toHaveBeenCalledTimes(weekStarts.length);
  });

  it("fetches missing Bluesky weeks in order and saves them once", async () => {
    const testCase = setup("term", weeks, posts.slice(0, 9));
    testCase.fetchWeeklyPostCount.mockImplementation(async (_term: string, weekStart: string) => ({ count: weekStart === weekStarts[9] ? 54 : 7, capped: weekStart === weekStarts[10] }));
    const result = await getProductNetTrend(testCase.deps, "P-001");
    expect(testCase.fetchWeeklyPostCount).toHaveBeenCalledTimes(3);
    expect(testCase.fetchWeeklyPostCount.mock.calls.map(call => call[1])).toEqual(weekStarts.slice(9));
    expect(testCase.saveBlueskyWeekly).toHaveBeenCalledTimes(1);
    expect(testCase.saveBlueskyWeekly.mock.calls[0][2]).toEqual([
      { weekStart: weekStarts[9], count: 54, capped: false },
      { weekStart: weekStarts[10], count: 7, capped: true },
      { weekStart: weekStarts[11], count: 7, capped: false },
    ]);
    expect(result).toMatchObject({ state: "ok", posts: expect.arrayContaining([{ weekStart: weekStarts[9], count: 54, capped: false }]) });
  });

  it("refetches an unsettled Bluesky week without fetching Wikipedia", async () => {
    const cachedPosts = posts.map((post, index) => index === posts.length - 1 ? { ...post, fetchedAt: unsettledFetchedAt } : post);
    const testCase = setup("term", weeks, cachedPosts);
    testCase.fetchWeeklyPostCount.mockResolvedValue({ count: 54, capped: false });
    const result = await getProductNetTrend(testCase.deps, "P-001");
    expect(testCase.fetchDailyViews).not.toHaveBeenCalled();
    expect(testCase.fetchWeeklyPostCount).toHaveBeenCalledTimes(1);
    expect(testCase.fetchWeeklyPostCount).toHaveBeenCalledWith("term", weekStarts[11]);
    expect(testCase.saveBlueskyWeekly).toHaveBeenCalledTimes(1);
    expect(testCase.saveBlueskyWeekly.mock.calls[0][2]).toEqual([{ weekStart: weekStarts[11], count: 54, capped: false }]);
    expect(result).toMatchObject({ state: "ok", posts: expect.arrayContaining([{ weekStart: weekStarts[11], count: 54, capped: false }]) });
  });

  it("fetches only Bluesky when a Wikipedia cache is settled and a Bluesky week is missing", async () => {
    const testCase = setup("term", weeks, posts.slice(0, 11));
    await expect(getProductNetTrend(testCase.deps, "P-001")).resolves.toMatchObject({ state: "ok" });
    expect(testCase.fetchDailyViews).not.toHaveBeenCalled();
    expect(testCase.fetchWeeklyPostCount).toHaveBeenCalledTimes(1);
    expect(testCase.saveWeekly).not.toHaveBeenCalled();
  });

  it("propagates a Bluesky error without saving the failed week", async () => {
    const testCase = setup("term", weeks, posts.slice(0, 11));
    testCase.fetchWeeklyPostCount.mockRejectedValue(new Error("503"));
    await expect(getProductNetTrend(testCase.deps, "P-001")).rejects.toThrow("503");
    expect(testCase.saveBlueskyWeekly).not.toHaveBeenCalled();
  });

  it("propagates Wikipedia errors without saving", async () => {
    const testCase = setup("term");
    testCase.fetchDailyViews.mockRejectedValue(new Error("503"));
    await expect(getProductNetTrend(testCase.deps, "P-001")).rejects.toThrow("503");
    expect(testCase.saveWeekly).not.toHaveBeenCalled();
    expect(testCase.saveArticleCheck).not.toHaveBeenCalled();
    expect(testCase.saveBlueskyWeekly).not.toHaveBeenCalled();
  });

  it("keys both cache reads by the current term", async () => {
    const testCase = setup("new term", weeks, posts);
    await getProductNetTrend(testCase.deps, "P-001");
    expect(testCase.listWeekly).toHaveBeenCalledWith("P-001", "new term", weekStarts);
    expect(testCase.listBlueskyWeekly).toHaveBeenCalledWith("P-001", "new term", weekStarts);
  });
});

describe("netTrendRepositoryAt", () => {
  const checkCases: { name: string; checkedAt: string; visible: boolean }[] = [
    { name: "a check recorded before the time point is read", checkedAt: "2026-11-30T23:59:59.000Z", visible: true },
    { name: "a check recorded at the time point is read", checkedAt: "2026-12-01T00:00:00.000Z", visible: true },
    { name: "a check recorded after the time point is hidden", checkedAt: "2026-12-01T00:00:01.000Z", visible: false },
  ];
  it.each(checkCases)("$name", async ({ checkedAt, visible }) => {
    const check = { articleFound: false, checkedAt };
    const inner = { listWeekly: vi.fn(), saveWeekly: vi.fn(), getArticleCheck: vi.fn().mockResolvedValue(check), saveArticleCheck: vi.fn(), listBlueskyWeekly: vi.fn(), saveBlueskyWeekly: vi.fn() };
    const readOnly = netTrendRepositoryAt(inner, "2026-12-01");
    expect(await readOnly.getArticleCheck("P-001", "term")).toEqual(visible ? check : null);
  });
  it("writes nothing to the shared cache", async () => {
    const inner = { listWeekly: vi.fn(), saveWeekly: vi.fn(), getArticleCheck: vi.fn(), saveArticleCheck: vi.fn(), listBlueskyWeekly: vi.fn(), saveBlueskyWeekly: vi.fn() };
    const readOnly = netTrendRepositoryAt(inner, "2026-12-01");
    await readOnly.saveWeekly("P-001", "term", [], "2026-12-01T00:00:00.000Z");
    await readOnly.saveArticleCheck("P-001", "term", true, "2026-12-01T00:00:00.000Z");
    await readOnly.saveBlueskyWeekly("P-001", "term", [], "2026-12-01T00:00:00.000Z");
    expect(inner.saveWeekly).not.toHaveBeenCalled();
    expect(inner.saveArticleCheck).not.toHaveBeenCalled();
    expect(inner.saveBlueskyWeekly).not.toHaveBeenCalled();
  });
});
