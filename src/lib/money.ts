export const formatYen = (value: number | null): string =>
  value === null ? "－" : `¥${Math.round(value).toLocaleString("ja-JP")}`;
