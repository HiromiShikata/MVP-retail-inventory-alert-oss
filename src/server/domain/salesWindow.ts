import { addDays } from "./isoDate";
export const RECENT_SALES_WINDOW_DAYS = 28;
export const recentSalesWindowBounds = (asOfDate: string) => {
  const endDate = addDays(asOfDate, -1);
  const startDate = addDays(endDate, -(RECENT_SALES_WINDOW_DAYS - 1));
  return { startDate, endDate, previousStartDate: addDays(startDate, -RECENT_SALES_WINDOW_DAYS), previousEndDate: addDays(startDate, -1) };
};
