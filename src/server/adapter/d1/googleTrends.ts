import type { GoogleTrendCategoryTerm } from "../../domain/googleTrendsTerm";
import type { GoogleTrendsRepository } from "../../usecases/ports";

export class D1GoogleTrendsRepository implements GoogleTrendsRepository {
  constructor(private readonly db: D1Database) {}
  private async all<T>(sql: string, ...args: unknown[]): Promise<T[]> {
    return (await this.db.prepare(sql).bind(...args).all<T>()).results;
  }
  listByTerm(searchTerm: string) {
    return this.listSeries("SELECT search_term searchTerm,weeks_json weeksJson FROM google_trends_term_series WHERE search_term=?", searchTerm);
  }
  listAll() {
    return this.listSeries("SELECT search_term searchTerm,weeks_json weeksJson FROM google_trends_term_series ORDER BY search_term");
  }
  private async listSeries(sql: string, ...args: unknown[]) {
    const rows = await this.all<{ searchTerm: string; weeksJson: string }>(sql, ...args);
    return rows.flatMap((row) => (JSON.parse(row.weeksJson) as [string, number, string][]).map(([weekStart, value, fetchedAt]) => ({ searchTerm: row.searchTerm, weekStart, value, fetchedAt })));
  }
  listCategoryTerms() {
    return this.all<GoogleTrendCategoryTerm>("SELECT category,search_term searchTerm FROM google_trends_category_terms ORDER BY category");
  }
}
