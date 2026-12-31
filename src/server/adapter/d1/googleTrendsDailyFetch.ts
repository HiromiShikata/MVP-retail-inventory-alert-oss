import {
  googleTrendsSearchTermOf,
  type GoogleTrendCategoryTerm,
} from "../../domain/googleTrendsTerm";
import type { GoogleTrendsFetchRepository } from "../../usecases/ports";

export class D1GoogleTrendsFetchRepository implements GoogleTrendsFetchRepository {
  constructor(private readonly db: D1Database) {}
  async listRequests() {
    return (
      await this.db
        .prepare(
          "SELECT task_id taskId,search_term searchTerm,requested_at requestedAt FROM google_trends_request",
        )
        .all<{ taskId: string; searchTerm: string; requestedAt: string }>()
    ).results;
  }
  async listTerms() {
    const products = (
      await this.db
        .prepare("SELECT department,net_trend_term netTrendTerm FROM products")
        .all<{ department: string; netTrendTerm: string | null }>()
    ).results;
    const categories = (
      await this.db
        .prepare(
          "SELECT category,search_term searchTerm FROM google_trends_category_terms",
        )
        .all<GoogleTrendCategoryTerm>()
    ).results;
    const terms = products.map((product) =>
      googleTrendsSearchTermOf(
        { category: product.department, netTrendTerm: product.netTrendTerm },
        categories,
      ),
    );
    return [...new Set(terms.filter((term): term is string => term !== null))];
  }
  async saveSeries(
    searchTerm: string,
    weeks: { weekStart: string; value: number }[],
    fetchedAt: string,
  ) {
    await this.db.batch([
      this.db
        .prepare("DELETE FROM google_trends_weekly WHERE search_term=?")
        .bind(searchTerm),
      ...weeks.map((week) =>
        this.db
          .prepare(
            "INSERT INTO google_trends_weekly(search_term,week_start,value,fetched_at) VALUES(?,?,?,?)",
          )
          .bind(searchTerm, week.weekStart, week.value, fetchedAt),
      ),
      this.db
        .prepare(
          "INSERT OR REPLACE INTO google_trends_term_series(search_term,weeks_json) VALUES(?,?)",
        )
        .bind(
          searchTerm,
          JSON.stringify(
            weeks.map((week) => [week.weekStart, week.value, fetchedAt]),
          ),
        ),
      this.db
        .prepare(
          "UPDATE google_trends_fetch_failure SET resolved_at=? WHERE search_term=? AND resolved_at IS NULL",
        )
        .bind(fetchedAt, searchTerm),
    ]);
  }
  async deleteRequest(taskId: string) {
    await this.db
      .prepare("DELETE FROM google_trends_request WHERE task_id=?")
      .bind(taskId)
      .run();
  }
  async saveRequest(taskId: string, searchTerm: string, requestedAt: string) {
    await this.db
      .prepare(
        "INSERT INTO google_trends_request(task_id,search_term,requested_at) VALUES(?,?,?)",
      )
      .bind(taskId, searchTerm, requestedAt)
      .run();
  }
  async saveFailure(searchTerm: string, failedAt: string, reason: string) {
    await this.db
      .prepare(
        "INSERT OR REPLACE INTO google_trends_fetch_failure(search_term,failed_at,reason) VALUES(?,?,?)",
      )
      .bind(searchTerm, failedAt, reason)
      .run();
  }
  async listUnresolvedFailures(failedOn: string) {
    return (
      await this.db
        .prepare(
          "SELECT search_term searchTerm,failed_at failedAt,reason FROM google_trends_fetch_failure WHERE resolved_at IS NULL AND substr(failed_at,1,10)=? ORDER BY search_term",
        )
        .bind(failedOn)
        .all<{ searchTerm: string; failedAt: string; reason: string }>()
    ).results;
  }
}
