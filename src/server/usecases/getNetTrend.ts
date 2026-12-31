import { isNetTrendWeekSettled, netTrendChangeRatePercent, netTrendFetchRange, netTrendSearchTerm, netTrendWeekStarts, sumDailyViewsByWeek } from "../domain/netTrend";
import type { Product } from "../domain/types";
import { NotFoundError } from "../domain/errors";
import type { BlueskyPosts, NetTrendRepository, WikimediaPageviews } from "./ports";

export type NetTrendView = { state: "noValues"; term: string } | { state: "ok"; term: string; weeks: { weekStart: string; views: number }[] | null; posts: { weekStart: string; count: number; capped: boolean }[]; changeRatePercent: number | null };
type WeeklyViews = { weekStart: string; views: number };
type WeeklyPosts = { weekStart: string; count: number; capped: boolean };
type NetTrendDeps = { products: { get(productId: string): Promise<Product | undefined> }; netTrend: NetTrendRepository; pageviews: WikimediaPageviews; bluesky: BlueskyPosts; now: () => Date };

const loadWikimediaWeeks = async (deps: NetTrendDeps, productId: string, term: string, weekStarts: string[], now: Date): Promise<WeeklyViews[] | null> => {
  const cachedWeeks = await deps.netTrend.listWeekly(productId, term, weekStarts);
  const usableWeeks = new Map(cachedWeeks.filter((week) => weekStarts.includes(week.weekStart) && isNetTrendWeekSettled(week.weekStart, week.fetchedAt)).map((week) => [week.weekStart, week]));
  if (usableWeeks.size === weekStarts.length) return weekStarts.map((weekStart) => usableWeeks.get(weekStart)!).map(({ weekStart, views }) => ({ weekStart, views }));
  const check = await deps.netTrend.getArticleCheck(productId, term);
  if (check && !check.articleFound && now.getTime() - Date.parse(check.checkedAt) <= 24 * 60 * 60 * 1000) return null;
  const result = await deps.pageviews.fetchDailyViews(term, netTrendFetchRange(weekStarts));
  const nowIso = now.toISOString();
  if (result.kind === "articleNotFound") {
    await deps.netTrend.saveArticleCheck(productId, term, false, nowIso);
    return null;
  }
  const weeks = sumDailyViewsByWeek(result.items, weekStarts);
  await deps.netTrend.saveWeekly(productId, term, weeks, nowIso);
  await deps.netTrend.saveArticleCheck(productId, term, true, nowIso);
  return weeks;
};

const loadBlueskyWeeks = async (deps: NetTrendDeps, productId: string, term: string, weekStarts: string[], now: Date): Promise<WeeklyPosts[]> => {
  const cachedPosts = await deps.netTrend.listBlueskyWeekly(productId, term, weekStarts);
  const postByWeek = new Map<string, WeeklyPosts>(cachedPosts.filter((post) => weekStarts.includes(post.weekStart) && isNetTrendWeekSettled(post.weekStart, post.fetchedAt)).map((post) => [post.weekStart, { weekStart: post.weekStart, count: post.count, capped: post.capped }]));
  const fetchedPosts: WeeklyPosts[] = [];
  for (const weekStart of weekStarts) {
    if (postByWeek.has(weekStart)) continue;
    const post = await deps.bluesky.fetchWeeklyPostCount(term, weekStart);
    const row = { weekStart, ...post };
    postByWeek.set(weekStart, row);
    fetchedPosts.push(row);
  }
  if (fetchedPosts.length > 0) await deps.netTrend.saveBlueskyWeekly(productId, term, fetchedPosts, now.toISOString());
  return weekStarts.map((weekStart) => postByWeek.get(weekStart)).filter((post): post is WeeklyPosts => post !== undefined);
};

export const getProductNetTrend = async (deps: NetTrendDeps, productId: string): Promise<NetTrendView> => {
  const product = await deps.products.get(productId);
  if (!product) throw new NotFoundError();
  const term = netTrendSearchTerm(product.netTrendTerm, product.name);
  const now = deps.now();
  const weekStarts = netTrendWeekStarts(now);
  const weeks = await loadWikimediaWeeks(deps, productId, term, weekStarts, now);
  const posts = await loadBlueskyWeeks(deps, productId, term, weekStarts, now);
  const hasViews = weeks !== null && weeks.some((week) => week.views > 0);
  const hasPosts = posts.some((post) => post.count > 0 || post.capped);
  if (!hasViews && !hasPosts) return { state: "noValues", term };
  return { state: "ok", term, weeks, posts, changeRatePercent: weeks === null ? null : netTrendChangeRatePercent(weeks) };
};

export const netTrendRepositoryAt = (netTrend: NetTrendRepository, asOf: string): NetTrendRepository => {
  const asOfStart = Date.parse(`${asOf}T00:00:00Z`);
  return {
    ...netTrend,
    getArticleCheck: async (productId, term) => {
      const check = await netTrend.getArticleCheck(productId, term);
      return check && Date.parse(check.checkedAt) <= asOfStart ? check : null;
    },
    saveWeekly: async () => undefined,
    saveArticleCheck: async () => undefined,
    saveBlueskyWeekly: async () => undefined,
  };
};
