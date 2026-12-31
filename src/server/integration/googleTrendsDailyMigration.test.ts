import { env } from "cloudflare:test";
import { describe, expect, it } from "vitest";
import migration from "../../../migrations/0033_google_trends_daily_fetch.sql?raw";

describe("Google Trends daily fetch migration", () => {
  it("creates the request and failure tables with their persisted fields", async () => {
    const statements = migration.split(";").map(s => s.trim()).filter(Boolean);
    await env.DB.batch(statements.map(sql => env.DB.prepare(sql)));
    for (const [table, expected] of [
      ["google_trends_request", ["task_id", "search_term", "requested_at"]],
      ["google_trends_fetch_failure", ["search_term", "failed_at", "reason"]],
    ] as const) {
      const rows = await env.DB.prepare(`SELECT name FROM pragma_table_info('${table}')`).all<{ name: string }>();
      expect(rows.results.map((row: { name: string }) => row.name)).toEqual(expect.arrayContaining([...expected]));
    }
    await env.DB.prepare("INSERT INTO google_trends_request(task_id,search_term,requested_at) VALUES(?,?,?)").bind("id", "term", "2026-12-30T00:00:00.000Z").run();
    await env.DB.prepare("INSERT INTO google_trends_fetch_failure(search_term,failed_at,reason) VALUES(?,?,?)").bind("term", "2026-12-30T00:00:00.000Z", "failure").run();
    expect(await env.DB.prepare("SELECT task_id,search_term,requested_at FROM google_trends_request WHERE task_id='id'").first()).toEqual({ task_id: "id", search_term: "term", requested_at: "2026-12-30T00:00:00.000Z" });
    expect(await env.DB.prepare("SELECT search_term,failed_at,reason FROM google_trends_fetch_failure WHERE search_term='term'").first()).toEqual({ search_term: "term", failed_at: "2026-12-30T00:00:00.000Z", reason: "failure" });
  });
  it("adds nullable resolved_at without losing existing failure rows", async () => {
    const migrations = import.meta.glob("../../../migrations/0034*.sql", { eager: true, query: "?raw", import: "default" }) as Record<string, string>;
    const files = Object.values(migrations);
    expect(files).toHaveLength(1);
    await env.DB.batch(migration.split(";").map(s => s.trim()).filter(Boolean).map(sql => env.DB.prepare(sql)));
    const before = { search_term: "existing", failed_at: "2026-12-29T00:00:00.000Z", reason: "failure" };
    await env.DB.prepare("INSERT INTO google_trends_fetch_failure(search_term,failed_at,reason) VALUES(?,?,?)").bind(before.search_term, before.failed_at, before.reason).run();
    await env.DB.batch(files[0].split(";").map(s => s.trim()).filter(Boolean).map(sql => env.DB.prepare(sql)));
    const columns = await env.DB.prepare(`SELECT name, type, "notnull" FROM pragma_table_info('google_trends_fetch_failure')`).all<{ name: string; type: string; notnull: number }>();
    expect(columns.results).toContainEqual({ name: "resolved_at", type: "TEXT", notnull: 0 });
    expect(await env.DB.prepare("SELECT search_term,failed_at,reason,resolved_at FROM google_trends_fetch_failure WHERE search_term='existing'").first()).toEqual({ ...before, resolved_at: null });
  });

});
