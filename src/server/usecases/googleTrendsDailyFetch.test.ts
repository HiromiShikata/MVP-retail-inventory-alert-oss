import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";
import { runGoogleTrendsDailyPost, runGoogleTrendsDailyReceive } from "./googleTrendsDailyFetch";

const now = new Date("2026-12-30T00:00:00.000Z");
const login = "login-secret-value";
const password = "password-secret-value";
const iso = now.toISOString();
const day = (n: number) => new Date(Date.UTC(2025, 0, 6 + n)).toISOString().slice(0, 10);
const data = () => Array.from({ length: 48 }, (_, i) => ({ date_from: day(i * 7), date_to: day(i * 7 + 6), timestamp: String(1736121600 + 604800 * i), missing_data: false, values: [i] }));
const response = () => ({ status_code: 20000, tasks: [{ status_code: 20000, result: [{ keywords: ["fictional-search-term"], location_code: 2392, items: [{ type: "google_trends_graph", data: data() }] }] }] });

function database() {
  const sql = new DatabaseSync(":memory:");
  sql.exec(`CREATE TABLE products(id TEXT PRIMARY KEY, tenant_id TEXT, department TEXT, net_trend_term TEXT);
    CREATE TABLE google_trends_category_terms(category TEXT PRIMARY KEY, search_term TEXT NOT NULL);
    CREATE TABLE google_trends_request(task_id TEXT PRIMARY KEY, search_term TEXT NOT NULL, requested_at TEXT NOT NULL);
    CREATE TABLE google_trends_fetch_failure(search_term TEXT PRIMARY KEY, failed_at TEXT NOT NULL, reason TEXT NOT NULL, resolved_at TEXT);
    CREATE TABLE google_trends_weekly(search_term TEXT NOT NULL, week_start TEXT NOT NULL, value INTEGER NOT NULL, fetched_at TEXT NOT NULL, PRIMARY KEY(search_term,week_start));
    CREATE TABLE google_trends_term_series(search_term TEXT PRIMARY KEY, weeks_json TEXT NOT NULL);`);
  class Statement {
    values: (string | number | null)[] = [];
    constructor(public query: string) {}
    bind(...values: (string | number | null)[]) { this.values = values; return this; }
    async all() { return { results: sql.prepare(this.query).all(...this.values) }; }
    async first() { return sql.prepare(this.query).get(...this.values) ?? null; }
    async run() { sql.prepare(this.query).run(...this.values); return { success: true }; }
  }
  const db = {
    prepare: (query: string) => new Statement(query),
    batch: vi.fn(async (statements: Statement[]) => {
      sql.exec("BEGIN");
      try { for (const statement of statements) await statement.run(); sql.exec("COMMIT"); }
      catch (e) { sql.exec("ROLLBACK"); throw e; }
      return statements.map(() => ({ success: true }));
    }),
  };
  return { sql, db };
}
const rows = (sql: DatabaseSync, table: string) => sql.prepare(`SELECT * FROM ${table}`).all().map(row => ({ ...row }));
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const postReply = (id: string) => json({ status_code: 20000, tasks: [{ status_code: 20100, id }] });
const deps = (db: ReturnType<typeof database>["db"], fetch: typeof globalThis.fetch) => ({ db, fetch, login, password });
const seedPending = (sql: DatabaseSync) => sql.exec(`INSERT INTO google_trends_request VALUES ('task-1','fictional-search-term','2026-12-29T00:00:00.000Z');
  INSERT INTO google_trends_weekly VALUES ('fictional-search-term','2024-01-01',33,'old');
  INSERT INTO google_trends_term_series VALUES ('fictional-search-term','[["2024-01-01",33,"old"]]');`);
afterEach(() => vi.restoreAllMocks());

describe("daily Google Trends fetch", () => {
  it("posts each distinct resolved term across tenants once and skips pending tasks on the next run", async () => {
    const { sql, db } = database();
    sql.exec(`INSERT INTO google_trends_category_terms VALUES('books','fictional-search-term');
      INSERT INTO products VALUES ('a','tenant-a','books',NULL),('b','tenant-b','books',NULL),('c','tenant-b','books','alternate-term');`);
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).includes("/task_get/")) return json({ status_code: 20000, tasks: [{ status_code: 20000, result: [] }] });
      expect(String(input)).toBe("https://api.dataforseo.com/v3/keywords_data/google_trends/explore/task_post");
      expect(init?.method).toBe("POST");
      expect(new Headers(init?.headers).get("authorization")).toBe(`Basic ${btoa(`${login}:${password}`)}`);
      const body = JSON.parse(String(init?.body));
      expect(body).toEqual([{ keywords: [body[0].keywords[0]], location_name: "Japan", time_range: "past_12_months", type: "web" }]);
      return postReply(`id-${body[0].keywords[0]}`);
    });
    await runGoogleTrendsDailyPost(deps(db, fetch), now);
    expect(fetch.mock.calls.filter(([url]) => String(url).includes("task_post"))).toHaveLength(2);
    expect(rows(sql, "google_trends_request")).toEqual(expect.arrayContaining([
      { task_id: "id-fictional-search-term", search_term: "fictional-search-term", requested_at: iso }, { task_id: "id-alternate-term", search_term: "alternate-term", requested_at: iso },
    ]));
    expect(rows(sql, "google_trends_request")).toHaveLength(2);
    await runGoogleTrendsDailyPost(deps(db, fetch), new Date("2026-12-31T03:00:00.000Z"));
    expect(fetch.mock.calls.filter(([url]) => String(url).includes("task_post"))).toHaveLength(2);
    const requests = rows(sql, "google_trends_request");
    expect(new Set(requests.map(row => row.search_term)).size).toBe(requests.length);
  });

  it("saves a valid task result in one batch and removes its request", async () => {
    const { sql, db } = database(); seedPending(sql);
    sql.exec("DELETE FROM google_trends_weekly; DELETE FROM google_trends_term_series;");
    const fetch = vi.fn(async (input: RequestInfo | URL) => { expect(String(input)).toBe("https://api.dataforseo.com/v3/keywords_data/google_trends/explore/task_get/task-1"); return json(response()); });
    await runGoogleTrendsDailyReceive(deps(db, fetch), now);
    const expected = data().map(w => ({ search_term: "fictional-search-term", week_start: w.date_from, value: w.values[0], fetched_at: iso }));
    expect(rows(sql, "google_trends_weekly")).toEqual(expected);
    expect(rows(sql, "google_trends_term_series")).toEqual([{ search_term: "fictional-search-term", weeks_json: JSON.stringify(expected.map(w => [w.week_start, w.value, w.fetched_at])) }]);
    expect(rows(sql, "google_trends_request")).toEqual([]);
    expect(db.batch).toHaveBeenCalledTimes(1);
  });

  it("does not duplicate weekly or series rows on consecutive runs", async () => {
    const { sql, db } = database(); seedPending(sql);
    sql.exec("DELETE FROM google_trends_weekly; DELETE FROM google_trends_term_series;");
    const fetch = vi.fn(async () => json(response()));
    await runGoogleTrendsDailyReceive(deps(db, fetch), now); await runGoogleTrendsDailyReceive(deps(db, fetch), now);
    const weekly = rows(sql, "google_trends_weekly");
    expect(weekly).toHaveLength(48);
    expect(new Set(weekly.map(row => `${row.search_term}:${row.week_start}`)).size).toBe(weekly.length);
    expect(rows(sql, "google_trends_term_series")).toHaveLength(1);
    expect(rows(sql, "google_trends_request")).toEqual([]);
  });

  it.each([
    ["keywords", (r: ReturnType<typeof response>) => { r.tasks[0].result[0].keywords = ["other"]; }],
    ["location", (r: ReturnType<typeof response>) => { r.tasks[0].result[0].location_code = 1; }],
    ["47 weeks", (r: ReturnType<typeof response>) => { r.tasks[0].result[0].items[0].data.pop(); }],
    ...[6, 8].map(gap => [`${gap} day gap`, (r: ReturnType<typeof response>) => { const w = r.tasks[0].result[0].items[0].data[1]; w.date_from = day(gap); w.date_to = day(gap + 6); }] as const),
    ["end date", (r: ReturnType<typeof response>) => { r.tasks[0].result[0].items[0].data[0].date_to = day(5); }],
    ...[101, -1, 1.5, "1"].map(value => [`value ${value}`, (r: ReturnType<typeof response>) => { (r.tasks[0].result[0].items[0].data[0].values as unknown[])[0] = value; }] as const),
    ["missing data", (r: ReturnType<typeof response>) => { r.tasks[0].result[0].items[0].data[0].missing_data = true; }],
    ["duplicate", (r: ReturnType<typeof response>) => { r.tasks[0].result[0].items[0].data[1] = { ...r.tasks[0].result[0].items[0].data[0] }; }],
    ["top-level status", (r: ReturnType<typeof response>) => { r.status_code = 50000; }],
    ["task status", (r: ReturnType<typeof response>) => { r.tasks[0].status_code = 50000; }],
    ["HTTP 500", "http"], ["network exception", "network"], ["batch failure", "batch"],
  ] as const)("preserves previous data and records a failure on %s", async (_name, change) => {
    const { sql, db } = database(); seedPending(sql);
    const oldWeekly = rows(sql, "google_trends_weekly"); const oldSeries = rows(sql, "google_trends_term_series");
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = response(); if (typeof change === "function") change(r);
    if (change === "batch") db.batch.mockRejectedValueOnce(new Error(`batch ${login} ${password}`));
    const fetch = vi.fn(async () => { if (change === "network") throw new Error(`network ${login} ${password}`); return json(r, change === "http" ? 500 : 200); });
    await runGoogleTrendsDailyReceive(deps(db, fetch), now);
    expect(rows(sql, "google_trends_weekly")).toEqual(oldWeekly);
    expect(rows(sql, "google_trends_term_series")).toEqual(oldSeries);
    expect(rows(sql, "google_trends_request")).toEqual([]);
    const failures = rows(sql, "google_trends_fetch_failure");
    expect(failures).toHaveLength(1);
    expect(failures[0]).toMatchObject({ search_term: "fictional-search-term", failed_at: iso, reason: expect.any(String) });
    expect(String(failures[0].reason).length).toBeGreaterThan(0);
    expect(error).toHaveBeenCalled();
    for (const secret of [login, password]) { expect(JSON.stringify(failures)).not.toContain(secret); expect(JSON.stringify(error.mock.calls)).not.toContain(secret); }
  });

  it.each(["task", "http", "network"])("records a safe failure on posting %s", async kind => {
    const { sql, db } = database(); sql.exec("INSERT INTO products VALUES('a','tenant-a','books','fictional-search-term')");
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const fetch = vi.fn(async () => { if (kind === "network") throw new Error(`${login} ${password}`); return json({ status_code: 20000, tasks: [{ status_code: 40000, status_message: `${login} ${password}` }] }, kind === "http" ? 500 : 200); });
    await runGoogleTrendsDailyPost(deps(db, fetch), now);
    expect(rows(sql, "google_trends_request")).toEqual([]);
    const failures = rows(sql, "google_trends_fetch_failure"); expect(failures).toHaveLength(1);
    expect(failures[0]).toMatchObject({ search_term: "fictional-search-term", failed_at: iso, reason: expect.any(String) });
    expect(error).toHaveBeenCalled();
    for (const secret of [login, password]) { expect(JSON.stringify(failures)).not.toContain(secret); expect(JSON.stringify(error.mock.calls)).not.toContain(secret); }
  });
});


describe("split daily phases", () => {
  const receive = (db: ReturnType<typeof database>["db"], fetch: typeof globalThis.fetch, time = now) => runGoogleTrendsDailyReceive(deps(db, fetch), time);
  const post = (db: ReturnType<typeof database>["db"], fetch: typeof globalThis.fetch, time = now) => runGoogleTrendsDailyPost(deps(db, fetch), time);
  const addRequest = (sql: DatabaseSync, requestedAt: string) => sql.prepare("INSERT INTO google_trends_request VALUES (?, ?, ?)").run("task-1", "fictional-search-term", requestedAt);
  const addProduct = (sql: DatabaseSync) => sql.exec("INSERT INTO products VALUES('a','tenant-a','books','fictional-search-term')");

  it("receives a same-day request, saves its weekly values and authenticates", async () => {
    const { sql, db } = database();
    addRequest(sql, "2026-12-30T00:00:00.000Z");
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe("https://api.dataforseo.com/v3/keywords_data/google_trends/explore/task_get/task-1");
      expect(new Headers(init?.headers).get("authorization")).toBe(`Basic ${btoa(`${login}:${password}`)}`);
      return json(response());
    });
    await receive(db, fetch, new Date("2026-12-30T04:00:00.000Z"));
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(rows(sql, "google_trends_weekly")).toEqual(data().map(w => ({ search_term: "fictional-search-term", week_start: w.date_from, value: w.values[0], fetched_at: "2026-12-30T04:00:00.000Z" })));
    expect(rows(sql, "google_trends_request")).toEqual([]);
    expect(rows(sql, "google_trends_fetch_failure")).toEqual([]);
  });

  it.each([40601, 40602])("keeps pending status %i and does not repost", async code => {
    const { sql, db } = database(); addProduct(sql); addRequest(sql, "2026-12-29T00:00:00.000Z");
    const fetch = vi.fn(async () => json({ status_code: 20000, tasks: [{ status_code: code }] }));
    await receive(db, fetch);
    expect(rows(sql, "google_trends_request")).toEqual([{ task_id: "task-1", search_term: "fictional-search-term", requested_at: "2026-12-29T00:00:00.000Z" }]);
    expect(rows(sql, "google_trends_fetch_failure")).toEqual([]);
    expect(rows(sql, "google_trends_weekly")).toEqual([]);
    expect(rows(sql, "google_trends_term_series")).toEqual([]);
    await post(db, fetch, new Date("2026-12-31T03:00:00.000Z"));
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it.each(["http", "validation", "status"])("records retrieval failure for %s", async kind => {
    const { sql, db } = database(); addRequest(sql, "2026-12-29T00:00:00.000Z");
    const body = response();
    if (kind === "validation") body.tasks[0].result[0].keywords = ["other"];
    if (kind === "status") body.tasks[0].status_code = 40102;
    const fetch = vi.fn(async () => json(body, kind === "http" ? 500 : 200));
    await receive(db, fetch);
    expect(rows(sql, "google_trends_fetch_failure")).toEqual([{ search_term: "fictional-search-term", failed_at: iso, reason: "Google Trends result retrieval or save failed", resolved_at: null }]);
    expect(rows(sql, "google_trends_request")).toEqual([]);
    expect(rows(sql, "google_trends_weekly")).toEqual([]);
    expect(rows(sql, "google_trends_term_series")).toEqual([]);
  });

  it.each([40601, 40602].flatMap(code => [
    { code, requestedAt: "2026-12-27T01:00:00.000Z", expired: false },
    { code, requestedAt: "2026-12-27T00:00:00.000Z", expired: true },
  ]))("applies the three-day expiry to $code at $requestedAt", async ({ code, requestedAt, expired }) => {
    const { sql, db } = database(); addRequest(sql, requestedAt);
    await receive(db, vi.fn(async () => json({ status_code: 20000, tasks: [{ status_code: code }] })));
    expect(rows(sql, "google_trends_request")).toEqual(expired ? [] : [{ task_id: "task-1", search_term: "fictional-search-term", requested_at: requestedAt }]);
    expect(rows(sql, "google_trends_fetch_failure")).toEqual(expired ? [{ search_term: "fictional-search-term", failed_at: iso, reason: "Google Trends result retrieval or save failed", resolved_at: null }] : []);
    expect(rows(sql, "google_trends_weekly")).toEqual([]);
    expect(rows(sql, "google_trends_term_series")).toEqual([]);
  });

  it.each(["http", "body", "success"])("handles task post %s", async kind => {
    const { sql, db } = database(); addProduct(sql);
    const fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe("https://api.dataforseo.com/v3/keywords_data/google_trends/explore/task_post");
      expect(new Headers(init?.headers).get("authorization")).toBe(`Basic ${btoa(`${login}:${password}`)}`);
      return kind === "success" ? postReply("new-id") : json({ status_code: 50000, tasks: [{ status_code: 40000 }] }, kind === "http" ? 500 : 200);
    });
    await post(db, fetch);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(rows(sql, "google_trends_request")).toEqual(kind === "success" ? [{ task_id: "new-id", search_term: "fictional-search-term", requested_at: iso }] : []);
    expect(rows(sql, "google_trends_fetch_failure")).toEqual(kind === "success" ? [] : [{ search_term: "fictional-search-term", failed_at: iso, reason: "Google Trends task posting failed", resolved_at: null }]);
  });

  it("resolves an existing failure on success and reopens it on a later failure", async () => {
    const { sql, db } = database();
    sql.exec("INSERT INTO google_trends_fetch_failure(search_term, failed_at, reason) VALUES('fictional-search-term','old','old failure')");
    addRequest(sql, "2026-12-29T00:00:00.000Z");
    await receive(db, vi.fn(async () => json(response())));
    expect(rows(sql, "google_trends_fetch_failure")).toEqual([{ search_term: "fictional-search-term", failed_at: "old", reason: "old failure", resolved_at: iso }]);
    addRequest(sql, iso);
    const later = new Date("2026-12-31T04:00:00.000Z");
    await receive(db, vi.fn(async () => json({}, 500)), later);
    expect(rows(sql, "google_trends_fetch_failure")).toEqual([{ search_term: "fictional-search-term", failed_at: later.toISOString(), reason: "Google Trends result retrieval or save failed", resolved_at: null }]);
  });
});
