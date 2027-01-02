import { describe, expect, it } from "vitest";
import {
  buildGoogleTrendsRequestBody,
  googleTrendsResultWeeks,
  validateGoogleTrendsResult,
} from "./googleTrendsExplore";

const date = (day: number) =>
  new Date(Date.UTC(2025, 0, 6 + day)).toISOString().slice(0, 10);
const weeks = (length = 48) =>
  Array.from({ length }, (_, i) => ({
    date_from: date(i * 7),
    date_to: date(i * 7 + 6),
    timestamp: String(1736121600 + i * 604800),
    missing_data: false,
    values: [i % 101],
  }));
const result = (data = weeks()) => ({
  status_code: 20000,
  tasks: [
    {
      status_code: 20000,
      result: [
        {
          keywords: ["fictional-search-term"],
          location_code: 2392,
          items: [{ type: "google_trends_graph", data }],
        },
      ],
    },
  ],
});

describe("DataForSEO explore pure functions", () => {
  it("builds one Japan web task for each input term", () => {
    const cases = ["fictional-search-term", "term with spaces", "a&b"].map(
      (term) => ({
        term,
        expected: [
          {
            keywords: [term],
            location_name: "Japan",
            time_range: "past_12_months",
            type: "web",
          },
        ],
      }),
    );
    for (const { term, expected } of cases)
      expect(buildGoogleTrendsRequestBody(term)).toEqual(expected);
  });

  it("accepts only complete, consecutive weekly series for the requested term and location", () => {
    const cases: {
      name: string;
      mutate: (r: ReturnType<typeof result>) => void;
      valid: boolean;
    }[] = [
      { name: "valid", mutate: () => {}, valid: true },
      {
        name: "keyword",
        mutate: (r) => {
          r.tasks[0].result[0].keywords = ["other"];
        },
        valid: false,
      },
      {
        name: "location",
        mutate: (r) => {
          r.tasks[0].result[0].location_code = 1;
        },
        valid: false,
      },
      {
        name: "47 weeks",
        mutate: (r) => {
          r.tasks[0].result[0].items[0].data.pop();
        },
        valid: false,
      },
      ...[6, 8].map((gap) => ({
        name: `${gap}-day gap`,
        mutate: (r: ReturnType<typeof result>) => {
          const w = r.tasks[0].result[0].items[0].data[1];
          w.date_from = date(gap);
          w.date_to = date(gap + 6);
        },
        valid: false,
      })),
      {
        name: "bad end",
        mutate: (r) => {
          r.tasks[0].result[0].items[0].data[0].date_to = date(5);
        },
        valid: false,
      },
      ...[101, -1, 1.5, "10"].map((value) => ({
        name: `value ${value}`,
        mutate: (r: ReturnType<typeof result>) => {
          (r.tasks[0].result[0].items[0].data[0].values as unknown[])[0] =
            value;
        },
        valid: false,
      })),
      {
        name: "missing",
        mutate: (r) => {
          r.tasks[0].result[0].items[0].data[0].missing_data = true;
        },
        valid: false,
      },
      {
        name: "duplicate",
        mutate: (r) => {
          r.tasks[0].result[0].items[0].data[1] = {
            ...r.tasks[0].result[0].items[0].data[0],
          };
        },
        valid: false,
      },
    ];
    for (const { name, mutate, valid } of cases) {
      const input = result();
      mutate(input);
      expect(
        validateGoogleTrendsResult(input, "fictional-search-term"),
        name,
      ).toBe(valid);
    }
  });

  const partialLatestWeekCases = [
    {
      name: "53 weeks with a missing latest week",
      data: weeks(53),
      valid: true,
      expectedLength: 52,
    },
    {
      name: "48 weeks with a missing latest week",
      data: weeks(),
      valid: false,
      expectedLength: 0,
    },
    {
      name: "missing non-latest week",
      data: weeks(53),
      valid: false,
      expectedLength: 0,
    },
  ];
  partialLatestWeekCases[0].data[52].missing_data = true;
  partialLatestWeekCases[1].data[47].missing_data = true;
  partialLatestWeekCases[2].data[51].missing_data = true;

  it.each(partialLatestWeekCases)(
    "handles $name",
    ({ data, valid, expectedLength }) => {
      const input = result(data);
      expect(validateGoogleTrendsResult(input, "fictional-search-term")).toBe(
        valid,
      );
      const resultWeeks = googleTrendsResultWeeks(
        input,
        "fictional-search-term",
      );
      if (valid) {
        expect(resultWeeks).toHaveLength(expectedLength);
        expect(resultWeeks).toEqual(
          data.slice(0, 52).map((week) => ({
            weekStart: week.date_from,
            value: week.values[0],
          })),
        );
      } else {
        expect(resultWeeks).toBeNull();
      }
    },
  );
});
