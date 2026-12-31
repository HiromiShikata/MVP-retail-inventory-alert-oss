import { blueskySearchUrl, blueskyWeekFromHitsTotal, blueskyWeekRange } from "../../domain/bluesky";

const USER_AGENT = "retail-inventory-alert-prototype/1.0 (net trend weekly posts; https://retail-inventory-alert-prototype.web-proxy-script.workers.dev)";

export class BlueskyPosts {
  constructor(private readonly fetcher: typeof fetch) {}

  async fetchWeeklyPostCount(term: string, weekStart: string) {
    const url = blueskySearchUrl(term, blueskyWeekRange(weekStart));
    let response: Response;
    try {
      const request = new Request(url, { headers: { "User-Agent": USER_AGENT } });
      Object.defineProperty(request, "toString", { value: () => url });
      response = await this.fetcher.call(globalThis, request);
    } catch (error) {
      throw error instanceof Error ? error : new Error(String(error));
    }
    if (response.status !== 200) throw new Error(`Bluesky request failed with status ${response.status}`);
    const body = await response.json() as { hitsTotal?: unknown } | null;
    const hitsTotal = body?.hitsTotal;
    if (typeof hitsTotal !== "number" || !Number.isInteger(hitsTotal) || hitsTotal < 0) {
      throw new Error("Bluesky response has an invalid hitsTotal");
    }
    return blueskyWeekFromHitsTotal(hitsTotal);
  }
}
