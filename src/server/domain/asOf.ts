export type AsOfResult =
  | { ok: true; asOf?: string }
  | { ok: false; message: string };

export const parseAsOf = (value: string | null): AsOfResult => {
  if (value === null || value === "") return { ok: true };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return { ok: false, message: "Invalid asOf date" };
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
    ? { ok: true, asOf: value }
    : { ok: false, message: "Invalid asOf date" };
};

export type AsOfActionLog = {
  kind: string;
  target: string;
  at: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
};

export const statusAsOf = <T extends { status: string }>(
  current: T,
  logs: readonly AsOfActionLog[],
  asOf: string,
): T => {
  const dated = logs
    .filter((log) => log.at.slice(0, 10) <= asOf)
    .sort((left, right) => left.at.localeCompare(right.at));
  const latest = dated.at(-1)?.after?.status;
  if (typeof latest === "string") return { ...current, status: latest } as T;
  const earliest = logs.slice().sort((left, right) => left.at.localeCompare(right.at))[0]?.before?.status;
  return typeof earliest === "string" ? { ...current, status: earliest } as T : current;
};

export const recordsAsOf = <T extends { status: string }>(
  records: readonly T[],
  logsFor: (record: T) => readonly AsOfActionLog[],
  dateOf: (record: T) => string,
  asOf: string,
): T[] => records
  .filter((record) => dateOf(record).slice(0, 10) <= asOf)
  .map((record) => statusAsOf(record, logsFor(record), asOf));
