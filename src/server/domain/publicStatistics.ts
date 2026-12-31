import type { SalesPeriod } from "./salesAmount";

export type PublicStatisticsSource =
  "estat-household-survey" | "meti-commercial-dynamics";
export type HouseholdSurveyMonthValue = { period: SalesPeriod; yen: number };
export type HouseholdSurveyItemSeries = {
  code: string;
  name: string;
  majorCategory: string;
  months: HouseholdSurveyMonthValue[];
};

const householdMajorCategoryNames: Readonly<Record<string, string>> = {
  "1": "食料",
  "2": "住居",
  "3": "光熱・水道",
  "4": "家具・家事用品",
  "5": "被服及び履物",
  "6": "保健医療",
  "7": "交通・通信",
  "8": "教育",
  "9": "教養娯楽",
  "10": "その他の消費支出",
};

export const householdMajorCategoryName = (code: string): string | null =>
  householdMajorCategoryNames[code] ?? null;

const parseCsvLine = (line: string): string[] => {
  const values: string[] = [];
  let value = "";
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];
    if (character === '"' && quoted && line[index + 1] === '"') {
      value += '"';
      index += 1;
    } else if (character === '"') quoted = !quoted;
    else if (character === "," && !quoted) {
      values.push(value);
      value = "";
    } else value += character;
  }
  values.push(value);
  return values;
};

const normalize = (value: string): string =>
  value.replace(/^\uFEFF/, "").trim();
const yearFrom = (value: string): number | null => {
  const match = value.match(/(20\d{2})年/);
  return match ? Number(match[1]) : null;
};

type HouseholdSurveyCsvRows = {
  rows: string[][];
  header: string[];
  years: (number | null)[];
};

const readHouseholdSurveyCsvRows = (
  csvText: string,
): HouseholdSurveyCsvRows | null => {
  const rows = csvText
    .replaceAll("\r\n", "\n")
    .split("\n")
    .filter((line) => line.length > 0)
    .map(parseCsvLine);
  const headerIndex = rows.findIndex((row) => row.includes("品目分類"));
  if (headerIndex < 0) return null;
  const header = rows[headerIndex];
  const years: (number | null)[] = [];
  let currentYear: number | null = null;
  for (let index = 0; index < header.length; index += 1) {
    currentYear =
      yearFrom(rows[1]?.[index] ?? "") ??
      yearFrom(rows[2]?.[index] ?? "") ??
      currentYear;
    years[index] = currentYear;
  }
  return { rows: rows.slice(headerIndex + 1), header, years };
};

const readHouseholdSurveyRow = (
  row: string[],
  header: string[],
  years: (number | null)[],
): HouseholdSurveyItemSeries | null => {
  const name = normalize(row[7] ?? "");
  if (!name) return null;
  const months: HouseholdSurveyMonthValue[] = [];
  for (let index = 8; index < row.length; index += 1) {
    const year = years[index];
    const month = Number(normalize(header[index] ?? "").replace("月", ""));
    const amount = Number(normalize(row[index] ?? "").replaceAll(",", ""));
    if (
      year &&
      month >= 1 &&
      month <= 12 &&
      Number.isFinite(amount) &&
      normalize(row[index] ?? "") !== ""
    )
      months.push({
        period: `${year}-${String(month).padStart(2, "0")}`,
        yen: amount,
      });
  }
  if (months.length === 0) return null;
  const symbol = normalize(row[6] ?? "-");
  const subtotal = normalize(row[5] ?? "-");
  return {
    code: symbol !== "-" ? symbol : subtotal !== "-" ? subtotal : "-",
    name,
    majorCategory: normalize(row[2] ?? "-"),
    months,
  };
};

export const readHouseholdSurveyCsv = (
  csvText: string,
): HouseholdSurveyItemSeries[] => {
  const parsed = readHouseholdSurveyCsvRows(csvText);
  if (!parsed) return [];
  return parsed.rows
    .map((row) => readHouseholdSurveyRow(row, parsed.header, parsed.years))
    .filter((series): series is HouseholdSurveyItemSeries => series !== null);
};

export const joinHouseholdSurveySeries = (
  files: HouseholdSurveyItemSeries[][],
): HouseholdSurveyItemSeries[] => {
  const joined = new Map<string, HouseholdSurveyItemSeries>();
  for (const file of files)
    for (const series of file) {
      const existing = joined.get(series.name);
      if (existing) existing.months.push(...series.months);
      else joined.set(series.name, { ...series, months: [...series.months] });
    }
  return [...joined.values()].map((series) => ({
    ...series,
    months: [
      ...new Map(series.months.map((month) => [month.period, month])).values(),
    ].sort((left, right) => left.period.localeCompare(right.period)),
  }));
};

export const isServiceItemName = (name: string): boolean =>
  /(サービス|代$|料$|料金|入院料|診療代|治療代|受診料|月謝|旅行費|会費|関係費|祭祀費|冠婚葬祭費|保育費用|つきあい費|負担費)/.test(
    name,
  );

export const isNonFoodGoodsSeries = (
  series: HouseholdSurveyItemSeries,
): boolean =>
  ["4", "5", "6", "9", "10"].includes(series.majorCategory) &&
  !isServiceItemName(series.name);

export const readFinestHouseholdSurveyGoods = (
  csvText: string,
): HouseholdSurveyItemSeries[] => {
  const parsed = readHouseholdSurveyCsvRows(csvText);
  if (!parsed) return [];
  const dataRows = parsed.rows
    .map((row) => ({
      row,
      series: readHouseholdSurveyRow(row, parsed.header, parsed.years),
    }))
    .filter(
      (item): item is { row: string[]; series: HouseholdSurveyItemSeries } =>
        item.series !== null,
    );
  return dataRows
    .filter((item, index) => {
      const next = dataRows[index + 1];
      const hierarchy = Number(item.row[1]);
      const nextHierarchy = next ? Number(next.row[1]) : hierarchy;
      return (
        ["4", "5", "6", "9", "10"].includes(item.series.majorCategory) &&
        nextHierarchy <= hierarchy &&
        item.series.code !== "-" &&
        !isServiceItemName(item.series.name)
      );
    })
    .map((item) => item.series);
};

export const longestConsecutiveMonths = (periods: SalesPeriod[]): number => {
  const values = [...new Set(periods)].sort();
  let longest = 0;
  let current = 0;
  let previous: string | null = null;
  for (const period of values) {
    const [year, month] = period.split("-").map(Number);
    const previousParts = previous?.split("-").map(Number);
    const consecutive =
      previousParts &&
      previousParts[0] * 12 + previousParts[1] + 1 === year * 12 + month;
    current = consecutive ? current + 1 : 1;
    longest = Math.max(longest, current);
    previous = period;
  }
  return longest;
};

export type CommercialDynamicsStore =
  "home-improvement" | "drugstore" | "electronics";
export type CommercialDynamicsSeries = {
  store: CommercialDynamicsStore;
  code: string;
  name: string;
  months: { period: SalesPeriod; million_yen: number }[];
  excludes?: string;
};

const residualOthersAfter = "住宅設備家電";

const excludedCommercialName = (name: string): boolean =>
  /合計|総数|food|^year$|^number of establishments$|^sales of goods$/i.test(
    name.trim(),
  );
export const readCommercialDynamicsMonthlySheet = (
  cells: string[][],
  store: CommercialDynamicsStore,
): CommercialDynamicsSeries[] => {
  const headerIndex = cells.findIndex((row) =>
    row.some((cell) => cell.trim().toLowerCase() === "sales of goods"),
  );
  const englishNames =
    headerIndex >= 0 ? cells[headerIndex] : (cells[1] ?? cells[0] ?? []);
  const japaneseNames = headerIndex > 0 ? cells[headerIndex - 1] : [];
  const dataRows =
    headerIndex >= 0 ? cells.slice(headerIndex + 1) : cells.slice(2);
  const result: CommercialDynamicsSeries[] = [];
  for (let column = 2; column < englishNames.length; column += 1) {
    const code = englishNames[column] ?? "";
    if (!code || excludedCommercialName(code)) continue;
    const name = japaneseNames[column] ?? code;
    const excludes =
      name === "その他" && japaneseNames[column - 1] === residualOthersAfter
        ? residualOthersAfter
        : undefined;
    const months: { period: SalesPeriod; million_yen: number }[] = [];
    for (const row of dataRows) {
      const rawPeriod = row[1] ?? row[0] ?? "";
      const match =
        rawPeriod.match(/(20\d{2})年\s*(\d{1,2})月/) ??
        rawPeriod.match(/(20\d{2})(\d{2})/);
      const amount = Number((row[column] ?? "").replaceAll(",", ""));
      if (
        !match ||
        !Number.isFinite(amount) ||
        ["***", "X", "-", ""].includes((row[column] ?? "").trim())
      )
        continue;
      months.push({
        period: `${match[1]}-${String(Number(match[2])).padStart(2, "0")}`,
        million_yen: amount,
      });
    }
    if (months.length)
      result.push({
        store,
        code,
        name,
        months,
        ...(excludes ? { excludes } : {}),
      });
  }
  return result;
};

export const loadableSeriesEndPeriod: SalesPeriod = "2026-10";
export const loadableSeriesMinimumMonths = 60;

export const consecutiveMonthsEndingAt = (
  periods: SalesPeriod[],
  endPeriod: SalesPeriod,
): number => {
  const periodSet = new Set(periods);
  let count = 0;
  let [year, month] = endPeriod.split("-").map(Number);
  while (
    periodSet.has(`${year}-${String(month).padStart(2, "0")}` as SalesPeriod)
  ) {
    count += 1;
    month -= 1;
    if (month === 0) {
      month = 12;
      year -= 1;
    }
  }
  return count;
};

const nonGoodsHouseholdNames: ReadonlySet<string> = new Set([
  "世帯主こづかい",
  "他のこづかい",
  "贈与金",
  "寄付金",
  "国内遊学仕送り金",
  "他の諸雑費のその他",
]);

const breakdownParentNames: ReadonlySet<string> = new Set([
  "AV家電",
  "情報家電",
  "生活家電",
]);

const breakdownItemCodes: ReadonlySet<string> = new Set(["45X"]);
const breakdownItemNames: ReadonlySet<string> = new Set(["電子レンジ"]);

export const isLoadableHouseholdGoodsSeries = (
  series: HouseholdSurveyItemSeries,
): boolean =>
  !nonGoodsHouseholdNames.has(series.name) &&
  !breakdownParentNames.has(series.name) &&
  !breakdownItemNames.has(series.name) &&
  !breakdownItemCodes.has(series.code);

const commercialBreakdownParentNames: ReadonlySet<string> = new Set([
  "Audio visual home electronics",
  "Information appliances",
  "household appliances",
]);

export const isLoadableCommercialSeries = (
  series: CommercialDynamicsSeries,
): boolean =>
  !(
    series.store === "electronics" &&
    commercialBreakdownParentNames.has(series.code)
  );

export const hasLoadableRunEndingAtCutoff = (
  months: { period: SalesPeriod }[],
): boolean =>
  consecutiveMonthsEndingAt(
    months.map((month) => month.period),
    loadableSeriesEndPeriod,
  ) >= loadableSeriesMinimumMonths;
