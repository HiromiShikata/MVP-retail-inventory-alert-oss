const DAY_MILLISECONDS = 86400000;
export const RECENT_SALES_WINDOW_DAYS = 28;
const addDays = (isoDate: string, days: number): string => new Date(Date.parse(`${isoDate.slice(0, 10)}T00:00:00Z`) + days * DAY_MILLISECONDS).toISOString().slice(0, 10);
export const recentSalesWindowBounds = (asOfDate: string) => {
  const endDate = addDays(asOfDate, -1);
  const startDate = addDays(endDate, -(RECENT_SALES_WINDOW_DAYS - 1));
  return { startDate, endDate, previousStartDate: addDays(startDate, -RECENT_SALES_WINDOW_DAYS), previousEndDate: addDays(startDate, -1) };
};
