import { describe, expect, it } from "vitest";
import { googleTrendsCsvSql, parseGoogleTrendsCsv } from "./google-trends-csv-to-sql";

const csvOf = (term: string, rows: string[]): string => [
  "カテゴリ: すべてのカテゴリ",
  "",
  `週,${term}: (日本)`,
  ...rows,
].join("\n");

describe("parseGoogleTrendsCsv", () => {
  it.each([
    {
      name: "reads the search term and weekly values after the category line",
      csv: csvOf("漫画", ["2025-12-21,91", "2025-12-28,0"]),
      expected: { searchTerm: "漫画", weeks: [{ weekStart: "2025-12-21", value: 91 }, { weekStart: "2025-12-28", value: 0 }] },
    },
    {
      name: "accepts CRLF line endings and a trailing blank line",
      csv: "カテゴリ: すべてのカテゴリ\r\n\r\n週,サンプル商品A: (日本)\r\n2025-12-21,61\r\n\r\n",
      expected: { searchTerm: "サンプル商品A", weeks: [{ weekStart: "2025-12-21", value: 61 }] },
    },
  ])("$name", ({ csv, expected }) => {
    expect(parseGoogleTrendsCsv(csv)).toEqual(expected);
  });

  it.each([
    { name: "no 週 header", csv: "カテゴリ: すべてのカテゴリ\n2025-12-21,61", message: "has no 週 header line" },
    { name: "header without the Japan suffix", csv: "週,漫画: (米国)\n2025-12-21,61", message: "does not end with" },
    { name: "empty search term", csv: "週,: (日本)\n2025-12-21,61", message: "empty search term" },
    { name: "non-ISO week", csv: "週,漫画: (日本)\n2025/12/21,61", message: "is not a date" },
    { name: "impossible calendar date", csv: "週,漫画: (日本)\n2026-02-30,61", message: "is not a date" },
    { name: "value above 100", csv: "週,漫画: (日本)\n2025-12-21,101", message: "outside 0..100" },
    { name: "non-integer value", csv: "週,漫画: (日本)\n2025-12-21,6.5", message: "is not an integer" },
    { name: "extra column", csv: "週,漫画: (日本)\n2025-12-21,61,9", message: "is malformed" },
    { name: "non-consecutive weeks", csv: "週,漫画: (日本)\n2025-12-21,61\n2026-01-04,3", message: "not consecutive" },
    { name: "no data rows", csv: "週,漫画: (日本)\n", message: "has no weekly rows" },
    { name: "unexpected text before the header", csv: "ご利用ありがとうございます\n週,漫画: (日本)\n2025-12-21,61", message: "unexpected line before the header" },
  ])("rejects $name", ({ csv, message }) => {
    expect(() => parseGoogleTrendsCsv(csv)).toThrow(message);
  });
});

describe("googleTrendsCsvSql", () => {
  it("replaces each term's rows with escaped statements carrying the file's fetch time", () => {
    const sql = googleTrendsCsvSql([
      { csvText: csvOf("O'Brien", ["2025-12-21,7"]), fetchedAt: "2026-12-26T05:30:00.000Z" },
      { csvText: csvOf("漫画", ["2025-12-21,9", "2025-12-28,4"]), fetchedAt: "2026-12-26T05:31:00.000Z" },
    ]);
    expect(sql).toBe([
      "DELETE FROM google_trends_weekly WHERE search_term = 'O''Brien';",
      "INSERT INTO google_trends_weekly(search_term, week_start, value, fetched_at) VALUES ('O''Brien', '2025-12-21', 7, '2026-12-26T05:30:00.000Z');",
      "INSERT OR REPLACE INTO google_trends_term_series(search_term, weeks_json) SELECT 'O''Brien', json_group_array(json_array(week_start, value, fetched_at)) FROM (SELECT week_start, value, fetched_at FROM google_trends_weekly WHERE search_term = 'O''Brien' ORDER BY week_start);",
      "DELETE FROM google_trends_weekly WHERE search_term = '漫画';",
      "INSERT INTO google_trends_weekly(search_term, week_start, value, fetched_at) VALUES ('漫画', '2025-12-21', 9, '2026-12-26T05:31:00.000Z');",
      "INSERT INTO google_trends_weekly(search_term, week_start, value, fetched_at) VALUES ('漫画', '2025-12-28', 4, '2026-12-26T05:31:00.000Z');",
      "INSERT OR REPLACE INTO google_trends_term_series(search_term, weeks_json) SELECT 'O''Brien', json_group_array(json_array(week_start, value, fetched_at)) FROM (SELECT week_start, value, fetched_at FROM google_trends_weekly WHERE search_term = 'O''Brien' ORDER BY week_start);",
      "INSERT OR REPLACE INTO google_trends_term_series(search_term, weeks_json) SELECT '漫画', json_group_array(json_array(week_start, value, fetched_at)) FROM (SELECT week_start, value, fetched_at FROM google_trends_weekly WHERE search_term = '漫画' ORDER BY week_start);",
      "",
    ].join("\n"));
  });

  it("produces no statements for no input", () => {
    expect(googleTrendsCsvSql([])).toBe("");
  });

  it("fails the whole batch when one file is malformed", () => {
    expect(() => googleTrendsCsvSql([
      { csvText: csvOf("漫画", ["2025-12-21,9"]), fetchedAt: "2026-12-26T05:31:00.000Z" },
      { csvText: "週,雑貨: (日本)\n2025-12-21,200", fetchedAt: "2026-12-26T05:31:00.000Z" },
    ])).toThrow("outside 0..100");
  });
});

describe("generated fictional seed", () => {
  it("contains every weekly row of the fictional sample", async () => {
    const { readdir, readFile } = await import("node:fs/promises");
    const dataDir = new URL("../data/google-trends/", import.meta.url);
    const migration = await readFile(new URL("../migrations/0031_google_trends_seed.sql", import.meta.url), "utf8");
    const csvNames = (await readdir(dataDir)).filter((name) => name.endsWith(".csv"));
    expect(csvNames).toEqual(["fictional-search-term.csv"]);
    let rowCount = 0;
    for (const name of csvNames) {
      const { searchTerm, weeks } = parseGoogleTrendsCsv(await readFile(new URL(name, dataDir), "utf8"));
      expect(migration).toContain(`DELETE FROM google_trends_weekly WHERE search_term = '${searchTerm.replaceAll("'", "''")}';`);
      for (const week of weeks) {
        rowCount += 1;
        expect(migration).toContain(`VALUES ('${searchTerm.replaceAll("'", "''")}', '${week.weekStart}', ${week.value}, `);
      }
    }
    expect(rowCount).toBe(52);
    expect(migration.split("\n").filter((line) => line.startsWith("INSERT INTO google_trends_weekly")).length).toBe(52);
  });
});
