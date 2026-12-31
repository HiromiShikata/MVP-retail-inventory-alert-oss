export type ChartPoint = { x: number; sales: number; stock: number };
export function makeMonthlyChart(monthlySales: readonly number[], stock: number): ChartPoint[];
export function makeMonthlyChart(seed: number): ChartPoint[];
export function makeMonthlyChart(monthlySalesOrSeed: readonly number[] | number, stock = 0): ChartPoint[] {
  if (typeof monthlySalesOrSeed === "number") return Array.from({ length: 12 }, (_, index) => ({ x: index, sales: Math.round(monthlySalesOrSeed * (0.7 + index / 30)), stock: Math.max(0, Math.round(monthlySalesOrSeed * (1.4 - index / 18))) }));
  return Array.from({ length: 12 }, (_, index) => ({ x: index, sales: monthlySalesOrSeed[index] ?? 0, stock: Math.max(0, stock + monthlySalesOrSeed.slice(index + 1).reduce((total, value) => total + value, 0)) }));
}
export const chartPolyline = (points: ChartPoint[], key: "sales" | "stock", width: number, height: number, max = Math.max(...points.map((point) => point[key]), 1)): string => { return points.map((point, index) => `${(index / (points.length - 1)) * width},${height - (point[key] / max) * height}`).join(" "); };
