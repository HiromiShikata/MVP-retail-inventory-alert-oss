import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, vi } from "vitest";
import { D1GoogleTrendsFetchRepository } from "../adapter/d1/googleTrendsDailyFetch";
import { sendGoogleTrendsDailyFailureNotice } from "./googleTrendsFailureNotice";
import type { MailMessage, MailSendResult, MailSender } from "./mailSender";

type FailureRow = { search_term: string; failed_at: string; reason: string; resolved_at: string | null };

const now = new Date("2026-12-30T04:00:00.000Z");
const today = "2026-12-30T03:00:00.000Z";
const to = "operator@example.com";
const failure = (search_term: string, reason: string, failed_at = today, resolved_at: string | null = null): FailureRow => ({
  search_term,
  failed_at,
  reason,
  resolved_at,
});

function database(rows: FailureRow[]) {
  const sql = new DatabaseSync(":memory:");
  sql.exec(
    "CREATE TABLE google_trends_fetch_failure(search_term TEXT PRIMARY KEY, failed_at TEXT NOT NULL, reason TEXT NOT NULL, resolved_at TEXT)",
  );
  for (const row of rows)
    sql
      .prepare("INSERT INTO google_trends_fetch_failure VALUES (?,?,?,?)")
      .run(row.search_term, row.failed_at, row.reason, row.resolved_at);
  class Statement {
    values: (string | number | null)[] = [];
    constructor(public query: string) {}
    bind(...values: (string | number | null)[]) {
      this.values = values;
      return this;
    }
    async all() {
      return { results: sql.prepare(this.query).all(...this.values) };
    }
    async first() {
      return sql.prepare(this.query).get(...this.values) ?? null;
    }
    async run() {
      sql.prepare(this.query).run(...this.values);
      return { success: true };
    }
  }
  return { prepare: (query: string) => new Statement(query) } as unknown as D1Database;
}

describe("sendGoogleTrendsDailyFailureNotice", () => {
  it("sends one notice per day for unresolved failures dated today and reports each case's outcome", async () => {
    const cases: {
      name: string;
      rows: FailureRow[];
      to: string | undefined;
      reply?: MailSendResult;
      sent: number;
      contains: string[];
      excludes: string[];
      result: MailSendResult | undefined;
      logged: boolean;
    }[] = [
      {
        name: "one mail lists today's unresolved failures only",
        rows: [
          failure("fictional-search-term", "Google Trends task posting failed"),
          failure("fictional-second-term", "Google Trends result retrieval or save failed"),
          failure("resolved-term", "Google Trends task posting failed", today, "2026-12-30T04:00:00.000Z"),
          failure("previous-day-term", "Google Trends task posting failed", "2026-12-29T03:00:00.000Z"),
        ],
        to,
        sent: 1,
        contains: ["fictional-search-term", "fictional-second-term", "Google Trends task posting failed", "Google Trends result retrieval or save failed"],
        excludes: ["resolved-term", "previous-day-term"],
        result: { ok: true },
        logged: false,
      },
      {
        name: "nothing is sent when no unresolved failure is dated today",
        rows: [failure("resolved-term", "Google Trends task posting failed", today, "2026-12-30T04:00:00.000Z")],
        to,
        sent: 0,
        contains: [],
        excludes: [],
        result: undefined,
        logged: false,
      },
      {
        name: "a missing recipient is reported as not_configured, not as sent",
        rows: [failure("fictional-search-term", "Google Trends task posting failed")],
        to: undefined,
        sent: 0,
        contains: [],
        excludes: [],
        result: { ok: false, reason: "not_configured" },
        logged: true,
      },
      {
        name: "a failed send is reported as send_failed, not as sent",
        rows: [failure("fictional-search-term", "Google Trends task posting failed")],
        to,
        reply: { ok: false, reason: "send_failed" },
        sent: 1,
        contains: ["fictional-search-term"],
        excludes: [],
        result: { ok: false, reason: "send_failed" },
        logged: true,
      },
    ];
    for (const c of cases) {
      const outbox: MailMessage[] = [];
      const errors = vi.spyOn(console, "error").mockImplementation(() => {});
      const mailSender: MailSender = {
        send: vi.fn(async (message: MailMessage): Promise<MailSendResult> => {
          outbox.push(message);
          return c.reply ?? { ok: true };
        }),
      };
      const result = await sendGoogleTrendsDailyFailureNotice(
        {
          repository: new D1GoogleTrendsFetchRepository(database(c.rows)),
          mailSender,
          to: c.to,
        },
        now,
      );
      expect(outbox.length, c.name).toBe(c.sent);
      expect(result, c.name).toEqual(c.result);
      expect(errors.mock.calls.length > 0, c.name).toBe(c.logged);
      const text = JSON.stringify(outbox);
      for (const term of c.contains) expect(text, c.name).toContain(term);
      for (const term of c.excludes) expect(text, c.name).not.toContain(term);
      if (c.sent > 0) expect(outbox[0]?.to, c.name).toBe(to);
      errors.mockRestore();
    }
  });
});
