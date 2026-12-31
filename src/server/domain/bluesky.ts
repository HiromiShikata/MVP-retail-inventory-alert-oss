export const BLUESKY_REQUEST_LIMIT = 1;
export const BLUESKY_HITS_CAP = 10000;

export const blueskyWeekRange = (weekStart: string) => {
  const until = new Date(`${weekStart}T00:00:00Z`);
  until.setUTCDate(until.getUTCDate() + 7);
  return { since: `${weekStart}T00:00:00Z`, until: `${until.toISOString().slice(0, 10)}T00:00:00Z` };
};

export const blueskySearchUrl = (term: string, range: { since: string; until: string }) => {
  const parameters = new URLSearchParams();
  parameters.set("q", term);
  parameters.set("lang", "ja");
  parameters.set("limit", String(BLUESKY_REQUEST_LIMIT));
  parameters.set("since", range.since);
  parameters.set("until", range.until);
  return `https://api.bsky.app/xrpc/app.bsky.feed.searchPosts?${parameters.toString()}`;
};

export const blueskyWeekFromHitsTotal = (hitsTotal: number) => ({
  count: hitsTotal,
  capped: hitsTotal >= BLUESKY_HITS_CAP,
});
