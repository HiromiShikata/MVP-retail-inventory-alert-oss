export const NET_TREND_SETTLE_DAYS = 2;

export const isNetTrendWeekSettled = (weekStart: string, fetchedAt: string): boolean => {
  const settleAt = new Date(`${weekStart}T00:00:00Z`);
  settleAt.setUTCDate(settleAt.getUTCDate() + 7 + NET_TREND_SETTLE_DAYS);
  const fetchedAtTime = Date.parse(fetchedAt);
  return Number.isFinite(fetchedAtTime) && fetchedAtTime >= settleAt.getTime();
};

export const netTrendWeekStarts = (now: Date): string[] => {
  const monday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - ((now.getUTCDay() + 6) % 7)));
  monday.setUTCDate(monday.getUTCDate() - 12 * 7);
  return Array.from({ length: 12 }, (_, i) => { const d = new Date(monday); d.setUTCDate(d.getUTCDate() + i * 7); return d.toISOString().slice(0, 10); });
};
export const netTrendFetchRange = (weekStarts: string[]) => { const end = new Date(`${weekStarts[weekStarts.length - 1]}T00:00:00Z`); end.setUTCDate(end.getUTCDate() + 6); return { start: weekStarts[0].replaceAll("-", ""), end: end.toISOString().slice(0, 10).replaceAll("-", "") }; };
export const wikimediaArticleTitle = (term: string) => term.replaceAll(" ", "_");
export const wikimediaPageviewsUrl = (term: string, range: { start: string; end: string }) => `https://wikimedia.org/api/rest_v1/metrics/pageviews/per-article/ja.wikipedia/all-access/user/${encodeURIComponent(wikimediaArticleTitle(term))}/daily/${range.start}/${range.end}`;
export const sumDailyViewsByWeek = (items: { timestamp: string; views: number }[], weekStarts: string[]) => weekStarts.map(weekStart => { const start = Date.parse(`${weekStart}T00:00:00Z`); const end = start + 7 * 86400000; return { weekStart, views: items.filter(item => { const t = Date.UTC(Number(item.timestamp.slice(0, 4)), Number(item.timestamp.slice(4, 6)) - 1, Number(item.timestamp.slice(6, 8)), Number(item.timestamp.slice(8, 10))); return t >= start && t < end; }).reduce((sum, item) => sum + item.views, 0) }; });
export const netTrendChangeRatePercent = (weeks: { views: number }[]): number | null => { if (weeks.length < 2 || weeks[weeks.length - 2].views === 0) return null; return Math.round((weeks[weeks.length - 1].views - weeks[weeks.length - 2].views) / weeks[weeks.length - 2].views * 1000) / 10; };
export const niceAxisTop = (maxValue: number) => { if (maxValue === 0) return 1; const unit = 10 ** (String(Math.trunc(maxValue)).length - 1); return Math.ceil(maxValue / unit) * unit; };
export const netTrendSearchTerm = (registeredTerm: string | null | undefined, productName: string): string => registeredTerm ?? productName;
