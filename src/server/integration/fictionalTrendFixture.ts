export const seedFictionalTrendFixture = async (database: D1Database, searchTerm: string): Promise<void> => {
  const fixtureTrendFetchedAt = "2026-12-31T07:32:14.469Z";
  const fixtureTrendWeeks = Array.from({ length: 52 }, (_, index): [string, number, string] => [
    new Date(Date.parse("2025-12-21T00:00:00.000Z") + index * 7 * 86400000).toISOString().slice(0, 10),
    (index * 17 + 23) % 101,
    fixtureTrendFetchedAt,
  ]);
  await database.batch([
    database.prepare("DELETE FROM google_trends_weekly WHERE search_term = ?").bind(searchTerm),
    ...fixtureTrendWeeks.map(([weekStart, value]) => database.prepare("INSERT INTO google_trends_weekly(search_term, week_start, value, fetched_at) VALUES (?, ?, ?, ?)").bind(searchTerm, weekStart, value, fixtureTrendFetchedAt)),
    database.prepare("INSERT OR REPLACE INTO google_trends_term_series(search_term, weeks_json) VALUES (?, ?)").bind(searchTerm, JSON.stringify(fixtureTrendWeeks)),
  ]);
};
