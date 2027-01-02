const JAPAN_LOCATION_CODE = 2392;
const DAY_MILLISECONDS = 86400000;

type Week = {
  date_from: string;
  date_to: string;
  missing_data?: boolean;
  values: number[];
};
type Result = {
  keywords: string[];
  location_code: number;
  items: { type: string; data: Week[] }[];
};
type ResponseBody = {
  status_code: number;
  tasks: { status_code: number; id?: string; result?: Result[] }[];
};

export const buildGoogleTrendsRequestBody = (term: string) => [
  {
    keywords: [term],
    location_name: "Japan",
    time_range: "past_12_months",
    type: "web",
  },
];

export function googleTrendsResultWeeks(
  body: unknown,
  term: string,
): { weekStart: string; value: number }[] | null {
  const response = body as ResponseBody | null;
  const task = response?.tasks?.[0];
  const result = task?.result?.[0];
  const data = Array.isArray(result?.items)
    ? result.items.find((item) => item?.type === "google_trends_graph")?.data
    : null;
  if (
    response?.status_code !== 20000 ||
    task?.status_code !== 20000 ||
    !Array.isArray(result?.keywords) ||
    result.keywords.length !== 1 ||
    result.keywords[0] !== term ||
    result.location_code !== JAPAN_LOCATION_CODE ||
    !Array.isArray(data) ||
    data.length < 48
  )
    return null;
  let previous = 0;
  const weeks: { weekStart: string; value: number }[] = [];
  for (const [index, week] of data.entries()) {
    if (
      !week ||
      typeof week.date_from !== "string" ||
      typeof week.date_to !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(week.date_from) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(week.date_to)
    )
      return null;
    const start = Date.parse(`${week.date_from}T00:00:00.000Z`);
    const end = Date.parse(`${week.date_to}T00:00:00.000Z`);
    if (
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      new Date(start).toISOString().slice(0, 10) !== week.date_from ||
      new Date(end).toISOString().slice(0, 10) !== week.date_to ||
      end - start !== 6 * DAY_MILLISECONDS ||
      (weeks.length > 0 && start - previous !== 7 * DAY_MILLISECONDS)
    )
      return null;
    if (week.missing_data === true) {
      if (index !== data.length - 1) return null;
      continue;
    }
    if (
      !Array.isArray(week.values) ||
      !Number.isInteger(week.values[0]) ||
      week.values[0] < 0 ||
      week.values[0] > 100
    )
      return null;
    previous = start;
    weeks.push({ weekStart: week.date_from, value: week.values[0] });
  }
  return weeks.length >= 48 ? weeks : null;
}
export const validateGoogleTrendsResult = (body: unknown, term: string) =>
  googleTrendsResultWeeks(body, term) !== null;
