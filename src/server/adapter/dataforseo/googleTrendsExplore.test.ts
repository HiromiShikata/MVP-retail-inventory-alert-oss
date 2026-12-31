import { describe, expect, it } from "vitest";
import { buildGoogleTrendsRequestBody, validateGoogleTrendsResult } from "./googleTrendsExplore";

const date = (day: number) => new Date(Date.UTC(2025, 0, 6 + day)).toISOString().slice(0, 10);
const weeks = () => Array.from({ length: 48 }, (_, i) => ({ date_from: date(i * 7), date_to: date(i * 7 + 6), timestamp: String(1736121600 + i * 604800), missing_data: false, values: [i % 101] }));
const result = () => ({ status_code: 20000, tasks: [{ status_code: 20000, result: [{ keywords: ["fictional-search-term"], location_code: 2392, items: [{ type: "google_trends_graph", data: weeks() }] }] }] });

describe("DataForSEO explore pure functions", () => {
  it("builds one Japan web task for each input term", () => {
    const cases = ["fictional-search-term", "term with spaces", "a&b"].map((term) => ({ term, expected: [{ keywords: [term], location_name: "Japan", time_range: "past_12_months", type: "web" }] }));
    for (const { term, expected } of cases) expect(buildGoogleTrendsRequestBody(term)).toEqual(expected);
  });

  it("accepts only complete, consecutive weekly series for the requested term and location", () => {
    const cases: { name: string; mutate: (r: ReturnType<typeof result>) => void; valid: boolean }[] = [
      { name: "valid", mutate: () => {}, valid: true },
      { name: "keyword", mutate: r => { r.tasks[0].result[0].keywords = ["other"]; }, valid: false },
      { name: "location", mutate: r => { r.tasks[0].result[0].location_code = 1; }, valid: false },
      { name: "47 weeks", mutate: r => { r.tasks[0].result[0].items[0].data.pop(); }, valid: false },
      ...[6, 8].map(gap => ({ name: `${gap}-day gap`, mutate: (r: ReturnType<typeof result>) => { const w = r.tasks[0].result[0].items[0].data[1]; w.date_from = date(gap); w.date_to = date(gap + 6); }, valid: false })),
      { name: "bad end", mutate: r => { r.tasks[0].result[0].items[0].data[0].date_to = date(5); }, valid: false },
      ...[101, -1, 1.5, "10"].map(value => ({ name: `value ${value}`, mutate: (r: ReturnType<typeof result>) => { (r.tasks[0].result[0].items[0].data[0].values as unknown[])[0] = value; }, valid: false })),
      { name: "missing", mutate: r => { r.tasks[0].result[0].items[0].data[0].missing_data = true; }, valid: false },
      { name: "duplicate", mutate: r => { r.tasks[0].result[0].items[0].data[1] = { ...r.tasks[0].result[0].items[0].data[0] }; }, valid: false },
    ];
    for (const { name, mutate, valid } of cases) { const input = result(); mutate(input); expect(validateGoogleTrendsResult(input, "fictional-search-term"), name).toBe(valid); }
  });
});
