export const monthEndOf = (period: string): string => {
  const [year, month] = period.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year!, month!, 0)).getUTCDate();
  return `${period}-${String(lastDay).padStart(2, "0")}`;
};

export const shiftPeriod = (period: string, months: number): string => {
  const [year, month] = period.split("-").map(Number);
  const shifted = new Date(Date.UTC(year!, month! - 1 + months, 1));
  return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, "0")}`;
};

export const timePointOptions = (
  fromPeriod: string,
  toPeriod: string,
): string[] => {
  const options: string[] = [];
  for (
    let period = toPeriod;
    period >= fromPeriod;
    period = shiftPeriod(period, -1)
  )
    options.push(monthEndOf(period));
  return options;
};

export const timePointFromParam = (value: string | undefined): string | null =>
  value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
