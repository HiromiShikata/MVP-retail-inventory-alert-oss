import type { Sale } from "./types";
import { forecastDailyDemand, monthlyDailyRates, originMonthlyDailyRates } from "./demandPlanning";

const millisecondsPerDay = 86400000;
const day = (value: string): number => Date.UTC(Number(value.slice(0, 4)), Number(value.slice(5, 7)) - 1, Number(value.slice(8, 10)));
const dateAfterThreeMonths = (value: string): number => {
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const date = Number(value.slice(8, 10));
  const targetMonth = month + 2;
  const targetYear = year + Math.floor(targetMonth / 12);
  const targetMonthIndex = targetMonth % 12;
  const lastDay = new Date(Date.UTC(targetYear, targetMonthIndex + 1, 0)).getUTCDate();
  return Date.UTC(targetYear, targetMonthIndex, Math.min(date, lastDay));
};

export type ForecastAtAsOf = {
  forecastSalesQuantity: number;
  actualSalesAfterAsOf: number;
  forecastDifference: number | null;
};

type ForecastAtAsOfInput = {
  asOf: string;
  latestIngestedSoldOn: string;
  trendFactor?: number;
  demandForecastEnabled?: boolean;
} & (
  | { salesUpToAsOf: readonly Sale[]; allSales: readonly Sale[] }
  | { sales: readonly Sale[] }
);

export const forecastAtAsOf = (input: ForecastAtAsOfInput): ForecastAtAsOf => {
  const asOfDay = day(input.asOf);
  const salesUpToAsOf = "sales" in input
    ? input.sales.filter((sale) => sale.soldOn <= input.asOf)
    : input.salesUpToAsOf;
  const allSales = "sales" in input ? input.sales : input.allSales;
  const windowEnd = dateAfterThreeMonths(input.asOf);
  const windowDays = (windowEnd - asOfDay) / millisecondsPerDay;
  const dailyDemand = forecastDailyDemand((input.demandForecastEnabled === false ? originMonthlyDailyRates : monthlyDailyRates)(salesUpToAsOf, input.asOf)).dailyDemand;
  const forecastSalesQuantity = dailyDemand * (input.trendFactor ?? 1) * windowDays;
  const actualSalesAfterAsOf = allSales.filter((sale) => day(sale.soldOn) > asOfDay && day(sale.soldOn) <= windowEnd).reduce((sum, sale) => sum + sale.quantity, 0);
  const forecastDifference = forecastSalesQuantity === 0 || windowEnd > day(input.latestIngestedSoldOn)
    ? null
    : (actualSalesAfterAsOf - forecastSalesQuantity) / forecastSalesQuantity;
  return { forecastSalesQuantity, actualSalesAfterAsOf, forecastDifference };
};
