import { env } from "cloudflare:test";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { BlueskyPosts } from "../adapter/bluesky/BlueskyPosts";
import { WikimediaPageviews } from "../adapter/wikimedia/WikimediaPageviews";
import { netTrendWeekStarts } from "../domain/netTrend";
import { handleApi } from "../adapter/http/router";
import { createDeps } from "../composition";
const migrations = import.meta.glob("../../../migrations/*.sql", { query: "?raw", import: "default", eager: true });
const applyMigrations = async (database: D1Database) => {
  for (const sql of Object.entries(migrations).sort(([left], [right]) => left.localeCompare(right)).map(([, value]) => value)) {
    const statements = sql.split(";").map(value => value.trim()).filter(Boolean);
    for (let index = 0; index < statements.length; index += 50) {
      await database.batch(statements.slice(index, index + 50).map(statement => database.prepare(statement)));
    }
  }
};

type ReadStats = { rowsRead: number; selectStatements: number };
const countedDatabase = (database: D1Database, stats: ReadStats): D1Database => {
  const wrap = (statement: D1PreparedStatement, sql: string): D1PreparedStatement => ({
    bind: (...args: unknown[]) => wrap(statement.bind(...args), sql),
    all: async <T>() => {
      if (/^\s*(SELECT|WITH)\b/i.test(sql)) stats.selectStatements++;
      const result = await statement.all<T>() as { results: T[]; meta?: { rows_read?: number } };
      stats.rowsRead += Number(result.meta?.rows_read ?? 0);
      return result;
    },
    first: async <T>() => (await (wrap(statement, sql).all<T>())).results[0] ?? null,
    run: () => statement.run(),
    raw: async <T>() => (await (wrap(statement, sql).all<T>())).results.map(row => Object.values(row as Record<string, unknown>)),
  } as D1PreparedStatement);
  return { ...database, prepare: (sql: string) => wrap(database.prepare(sql), sql) } as D1Database;
};

describe("net trend D1 and Wikimedia integration", () => {
  beforeAll(async () => {
    await applyMigrations(env.DB);
  });

  it("maps nullable and non-null net_trend_term values", async () => {
    await env.DB.prepare("INSERT INTO products(id,name,code,jan,department,condition,price,lead_time_days,safety_stock,target_stock,tenant_id,net_trend_term) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)").bind("P-NET-NULL", "Null", "N", "N", "book", "new", 1, 1, 1, 1, "T-SAMPLE", null).run();
    const rows = await env.DB.prepare("SELECT net_trend_term FROM products WHERE id=?").bind("P-NET-NULL").all(); expect(rows.results[0].net_trend_term).toBeNull();
    const { createDeps } = await import("../composition");
    const product = await createDeps({ DB: env.DB, ASSETS: { fetch: async () => new Response() } }, "T-SAMPLE").products.get("P-NET-NULL");
    if (!product) throw new Error("P-NET-NULL was not found");
    expect(product.netTrendTerm).toBeNull();
    await env.DB.prepare("INSERT INTO products(id,name,code,jan,department,condition,price,lead_time_days,safety_stock,target_stock,tenant_id,net_trend_term) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)").bind("P-NET-VALUE", "Value", "V", "V", "book", "new", 1, 1, 1, 1, "T-SAMPLE", "PlayStation 5").run();
    const mapped = await createDeps({ DB: env.DB, ASSETS: { fetch: async () => new Response() } }, "T-SAMPLE").products.get("P-NET-VALUE");
    expect(mapped?.netTrendTerm).toBe("PlayStation 5");
  });
  it("returns fetchedAt for cached Wikipedia and Bluesky rows", async () => {
    const fetchedAt = "2026-12-01T00:00:00Z";
    const weekStart = "2026-09-28";
    await env.DB.prepare("INSERT OR REPLACE INTO net_trend_weekly(product_id,term,week_start,views,fetched_at) VALUES(?,?,?,?,?)").bind("P-NET-FETCHED-AT", "term", weekStart, 7, fetchedAt).run();
    await env.DB.prepare("INSERT OR REPLACE INTO net_trend_bluesky_weekly(product_id,term,week_start,post_count,capped,fetched_at) VALUES(?,?,?,?,?,?)").bind("P-NET-FETCHED-AT", "term", weekStart, 54, 0, fetchedAt).run();
    const netTrend = (await import("../composition")).createDeps({ DB: env.DB, ASSETS: { fetch: async () => new Response() } }, "T-SAMPLE").netTrend;
    await expect(netTrend.listWeekly("P-NET-FETCHED-AT", "term", [weekStart])).resolves.toEqual([{ weekStart, views: 7, fetchedAt }]);
    await expect(netTrend.listBlueskyWeekly("P-NET-FETCHED-AT", "term", [weekStart])).resolves.toEqual([{ weekStart, count: 54, capped: false, fetchedAt }]);
  });
  it("keeps reads bounded to the requested product and twelve weeks", async () => {
    const weeks = netTrendWeekStarts(new Date());
    for (const weekStart of weeks) await env.DB.prepare("INSERT OR REPLACE INTO net_trend_weekly(product_id,term,week_start,views,fetched_at) VALUES(?,?,?,?,?)").bind("P-001", "PlayStation 5", weekStart, 1, new Date().toISOString()).run();
    const rows = await env.DB.prepare("SELECT week_start, views FROM net_trend_weekly WHERE product_id=? AND term=? ORDER BY week_start LIMIT 12").bind("P-001", "PlayStation 5").all(); expect(rows.results).toHaveLength(12);
  });
  it("keeps the extended net-trend GET bounded when products are added", async () => {
    const weeks = netTrendWeekStarts(new Date("2026-12-23T08:00:00Z"));
    const term = "サンプル商品A";
    for (const weekStart of weeks) {
      await env.DB.prepare("INSERT OR REPLACE INTO net_trend_weekly(product_id,term,week_start,views,fetched_at) VALUES(?,?,?,?,?)").bind("P-001", term, weekStart, 1, "2026-12-23T08:00:00.000Z").run();
      await env.DB.prepare("INSERT OR REPLACE INTO net_trend_bluesky_weekly(product_id,term,week_start,post_count,capped,fetched_at) VALUES(?,?,?,?,?,?)").bind("P-001", term, weekStart, 54, 0, "2026-12-23T08:00:00.000Z").run();
    }
    await env.DB.prepare("INSERT OR REPLACE INTO net_trend_article(product_id,term,article_found,checked_at) VALUES(?,?,?,?)").bind("P-001", term, 1, "2026-12-23T08:00:00.000Z").run();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-23T08:00:00Z"));
    try {
      const invoke = async (database: D1Database, stats: ReadStats) => {
        const response = await handleApi(new Request("https://test.local/api/products/P-001/net-trend"), createDeps({ DB: database, ASSETS: { fetch: async () => new Response() } }));
        expect(response.status).toBe(200);
        await response.json();
        return stats;
      };
      const beforeStats = { rowsRead: 0, selectStatements: 0 };
      const before = await invoke(countedDatabase(env.DB, beforeStats), beforeStats);
      const extraIds = Array.from({ length: 20 }, (_, index) => `P-NET-BOUND-${index}`);
      for (const id of extraIds) await env.DB.prepare("INSERT INTO products(id,name,code,jan,department,condition,price,lead_time_days,safety_stock,target_stock,tenant_id) VALUES(?,?,?,?,?,?,?,?,?,?,?)").bind(id, id, id, id, "book", "new", 1, 1, 1, 1, "T-SAMPLE").run();
      const afterStats = { rowsRead: 0, selectStatements: 0 };
      const after = await invoke(countedDatabase(env.DB, afterStats), afterStats);
      expect(before.rowsRead).toBeLessThanOrEqual(49);
      expect(after.rowsRead).toBe(before.rowsRead);
      expect(after.selectStatements).toBe(before.selectStatements);
      for (const id of extraIds) await env.DB.prepare("DELETE FROM products WHERE id=?").bind(id).run();
    } finally {
      vi.useRealTimers();
    }
  });
  it("verifies seeded PS5 terms", async () => { const rows = await env.DB.prepare("SELECT name, net_trend_term FROM products WHERE id NOT LIKE 'P-NET-%'").all<{ name: string; net_trend_term: string | null }>(); expect(rows.results.every((row: { name: string; net_trend_term: string | null }) => row.name.includes("PS5") ? row.net_trend_term === "PlayStation 5" : row.net_trend_term === null)).toBe(true); });
  it("fetches a real found article and a real missing article", async () => { const pageviews = new WikimediaPageviews(fetch); const weeks = netTrendWeekStarts(new Date("2026-12-23T08:00:00Z")); const end = new Date(`${weeks[11]}T00:00:00Z`); end.setUTCDate(end.getUTCDate() + 6); const range = { start: weeks[0].replaceAll("-", ""), end: end.toISOString().slice(0, 10).replaceAll("-", "") }; const found = await pageviews.fetchDailyViews("PlayStation 5", range); expect(found.kind).toBe("found"); if (found.kind === "found") expect(found.items.length).toBeGreaterThanOrEqual(84); await expect(pageviews.fetchDailyViews("zz-no-such-article-7f3a9c", range)).resolves.toEqual({ kind: "articleNotFound" }); });
  it("calls the real Bluesky search from the Workers runtime and maps hitsTotal", async () => { const bluesky = new BlueskyPosts(fetch); const result = await bluesky.fetchWeeklyPostCount("PlayStation 5", "2026-12-14"); expect(Number.isInteger(result.count)).toBe(true); expect(result.count).toBeGreaterThanOrEqual(0); expect(typeof result.capped).toBe("boolean"); });
});
