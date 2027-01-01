const DAY_MILLISECONDS = 86400000;

const utcMidnightByIsoDate = new Map<string, number>();
const isoDateByEpochDay = new Map<number, string>();

export const utcMidnightMilliseconds = (isoDate: string): number => {
  const key = isoDate.slice(0, 10);
  const cached = utcMidnightByIsoDate.get(key);
  if (cached !== undefined) return cached;
  const milliseconds = Date.parse(`${key}T00:00:00Z`);
  if (!Number.isNaN(milliseconds)) utcMidnightByIsoDate.set(key, milliseconds);
  return milliseconds;
};

export const addDays = (isoDate: string, days: number): string => {
  const epochDay = (utcMidnightMilliseconds(isoDate) + days * DAY_MILLISECONDS) / DAY_MILLISECONDS;
  const cached = isoDateByEpochDay.get(epochDay);
  if (cached !== undefined) return cached;
  const result = new Date(epochDay * DAY_MILLISECONDS).toISOString().slice(0, 10);
  isoDateByEpochDay.set(epochDay, result);
  return result;
};
