import { readFile, stat } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export type GoogleTrendsCsvWeek = { weekStart: string; value: number };
export type GoogleTrendsCsv = { searchTerm: string; weeks: GoogleTrendsCsvWeek[] };
export type GoogleTrendsCsvInput = { csvText: string; fetchedAt: string };

const quote = (value: string): string => `'${value.replaceAll("'", "''")}'`;
const headerSuffix = ": (日本)";
const isoDatePattern = /^\d{4}-\d{2}-\d{2}$/;
const isValidIsoDate = (value: string): boolean => isoDatePattern.test(value) && new Date(`${value}T00:00:00.000Z`).toISOString().startsWith(value);
const weekMilliseconds = 7 * 24 * 60 * 60 * 1000;

export const parseGoogleTrendsCsv = (csvText: string): GoogleTrendsCsv => {
  const lines = csvText.split(/\r?\n/);
  const headerIndex = lines.findIndex((line) => line.startsWith("週,"));
  if (headerIndex < 0) throw new Error("Google Trends CSV has no 週 header line");
  const preamble = lines.slice(0, headerIndex).filter((line) => line.trim() !== "" && !line.startsWith("カテゴリ: "));
  if (preamble.length > 0) throw new Error(`Google Trends CSV has an unexpected line before the header: ${preamble[0]}`);
  const header = lines[headerIndex]!;
  const headerValue = header.slice("週,".length);
  if (!headerValue.endsWith(headerSuffix)) throw new Error(`Google Trends CSV header does not end with ${headerSuffix}: ${header}`);
  const searchTerm = headerValue.slice(0, -headerSuffix.length);
  if (searchTerm.trim() === "") throw new Error("Google Trends CSV header has an empty search term");
  const weeks: GoogleTrendsCsvWeek[] = [];
  for (const line of lines.slice(headerIndex + 1)) {
    if (line.trim() === "") continue;
    const [weekStart, valueText, ...rest] = line.split(",");
    if (rest.length > 0 || weekStart === undefined || valueText === undefined) throw new Error(`Google Trends CSV row is malformed: ${line}`);
    if (!isValidIsoDate(weekStart)) throw new Error(`Google Trends CSV week is not a date: ${line}`);
    if (!/^\d+$/.test(valueText)) throw new Error(`Google Trends CSV value is not an integer: ${line}`);
    const value = Number(valueText);
    if (value < 0 || value > 100) throw new Error(`Google Trends CSV value is outside 0..100: ${line}`);
    const previous = weeks.at(-1);
    if (previous !== undefined) {
      const gap = Date.parse(`${weekStart}T00:00:00.000Z`) - Date.parse(`${previous.weekStart}T00:00:00.000Z`);
      if (gap !== weekMilliseconds) throw new Error(`Google Trends CSV weeks are not consecutive at ${weekStart}`);
    }
    weeks.push({ weekStart, value });
  }
  if (weeks.length === 0) throw new Error(`Google Trends CSV has no weekly rows for ${searchTerm}`);
  return { searchTerm, weeks };
};

export const googleTrendsCsvSql = (inputs: GoogleTrendsCsvInput[]): string => {
  const statements = inputs.flatMap(({ csvText, fetchedAt }) => {
    const { searchTerm, weeks } = parseGoogleTrendsCsv(csvText);
    return [
      `DELETE FROM google_trends_weekly WHERE search_term = ${quote(searchTerm)};`,
      ...weeks.map((week) => `INSERT INTO google_trends_weekly(search_term, week_start, value, fetched_at) VALUES (${quote(searchTerm)}, ${quote(week.weekStart)}, ${week.value}, ${quote(fetchedAt)});`),
      `INSERT OR REPLACE INTO google_trends_term_series(search_term, weeks_json) SELECT ${quote(searchTerm)}, json_group_array(json_array(week_start, value, fetched_at)) FROM (SELECT week_start, value, fetched_at FROM google_trends_weekly WHERE search_term = ${quote(searchTerm)} ORDER BY week_start);`,
    ];
  });
  return statements.length === 0 ? "" : `${statements.join("\n")}\n`;
};

if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  const paths = process.argv.slice(2);
  if (paths.length === 0) throw new Error("Usage: node scripts/google-trends-csv-to-sql.ts <csv-file>...");
  const inputs = await Promise.all(paths.map(async (path) => ({
    csvText: await readFile(path, "utf8"),
    fetchedAt: (await stat(path)).mtime.toISOString(),
  })));
  process.stdout.write(googleTrendsCsvSql(inputs));
}
