import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import ProductsPresentation from "./index";
import type { ProductDemandForecastView } from "../../../domain/entities";
const product = { id: "P", name: "トレカ 拡張パック 星の守護者", jan: "J", code: "C", department: "book", condition: "new", price: 100, stock: 2, leadTimeDays: 1, safetyStock: 1, targetStock: 3, monthlySales: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], salesMonths: Array.from({ length: 12 }, (_, index) => `2026-${String(index + 1).padStart(2, "0")}`) };
describe("product presentation", () => it("lets names wrap inside their own cell and exposes sales/stock chart series, axes and line legend samples", () => {
  render(<ProductsPresentation rows={[product]} selected={product} onSelect={vi.fn()} />);
  expect(screen.getAllByText(product.name)[0].className).toContain("break-words");
  const chart = screen.getByRole("img", { name: "販売数と在庫数" });
  expect(chart.querySelectorAll("polyline")).toHaveLength(2);
  expect(chart.querySelector("g[aria-label='x-axis']")).toBeTruthy();
  expect(screen.getByText("販売数").querySelector("line")).toBeTruthy();
  const stockLineY = Number(chart.querySelectorAll("polyline")[1].getAttribute("points")?.split(" ")[0].split(",")[1]);
  expect(Number(chart.querySelector("[aria-label='stock-value']")?.getAttribute("y"))).toBeLessThan(stockLineY);
  expect(chart.querySelector("[aria-label='axis-max']")?.textContent).toBe("12");
  expect(chart.querySelector("[aria-label='axis-zero']")?.textContent).toBe("0");
  expect(Array.from(chart.querySelectorAll("[aria-label='x-tick']")).map((tick) => tick.textContent)).toEqual(["2026-01", "2026-05", "2026-09", "2026-12"]);
  expect(Number(chart.querySelector("[aria-label='axis-max']")?.getAttribute("font-size"))).toBeGreaterThanOrEqual(16);
  expect(screen.getByText("在庫数").querySelector("line")).toBeTruthy();
}));
it.each([
  { status: "loading", message: "読み込み中" },
  { status: "failed", message: "取得できませんでした" },
])("shows $status demand forecast state", ({ status, message }) => {
  render(<ProductsPresentation rows={[product]} selected={product} onSelect={vi.fn()} demandForecast={{ status } as never} />);
  expect(screen.getAllByText(message)).toHaveLength(2);
  expect(screen.queryByText("検索語が未登録です")).toBeNull();
  expect(screen.queryByText("未算出")).toBeNull();
});
it("shows loaded no-term and trend values distinctly from pending states", () => {
  const noTerm: ProductDemandForecastView = { trend: { state: "noTerm" }, forecast: { annualDaily: null, regularDaily: null, correction: { state: "noData" }, correctedDaily: null } };
  const loaded: ProductDemandForecastView = { trend: { state: "ok", term: "fictional-search-term", fetchedAt: "2026-12-21T00:00:00Z", weeks: [{ weekStart: "2026-12-14", value: 50 }] }, forecast: { annualDaily: 1, regularDaily: 1, correction: { state: "ok", factor: 1 }, correctedDaily: 1 } };
  const { rerender } = render(<ProductsPresentation rows={[product]} selected={product} onSelect={vi.fn()} demandForecast={{ status: "loaded", view: noTerm }} />);
  expect(screen.getByText("検索語が未登録です")).toBeTruthy();
  expect(screen.getAllByText("未算出")).toHaveLength(2);
  rerender(<ProductsPresentation rows={[product]} selected={product} onSelect={vi.fn()} demandForecast={{ status: "loaded", view: loaded }} />);
  expect(screen.queryByText("検索語が未登録です")).toBeNull();
  expect(screen.queryByText("読み込み中")).toBeNull();
  expect(screen.getByText("fictional-search-term")).toBeTruthy();
  expect(screen.getAllByText("1.00")).toHaveLength(4);
});
it("gives the product name its own minimum-width cell and keeps JAN and store code together", () => {
  render(<ProductsPresentation rows={[product]} selected={product} onSelect={vi.fn()} />);
  const row = screen.getAllByRole("button").find(button => button.textContent?.includes(product.name));
  expect(row?.children[0].className).toMatch(/(?:min-w-|w-)/);
  expect(row?.children[1].className).toMatch(/whitespace-nowrap/);
});
it("fits the combined product columns inside the list panel", () => {
  render(<ProductsPresentation rows={[product]} selected={product} onSelect={vi.fn()} demandForecast={{ status: "loading" } as never} />);
  const row = screen.getAllByRole("button").find(button => button.textContent?.includes(product.name));
  expect(row?.className).toContain("grid-cols-[minmax(0,1.8fr)_minmax(0,1fr)_minmax(0,100px)_minmax(0,70px)_minmax(0,120px)_minmax(0,100px)_minmax(0,130px)_minmax(0,130px)_minmax(0,130px)_minmax(0,80px)]");
  expect(row?.className).not.toContain("minmax(22rem");
  expect(row?.children).toHaveLength(10);
});
it("gives the JAN, price, and product name cells independent width constraints", () => {
  render(<ProductsPresentation rows={[product]} selected={product} onSelect={vi.fn()} />);
  const row = screen.getAllByRole("button").find(button => button.textContent?.includes(product.name));
  const cells = Array.from(row?.children ?? []);
  expect(cells[0]?.className).toMatch(/(?:^| )(?:min-w|w)-/);
  expect(cells[1]?.className).toMatch(/(?:^| )(?:min-w|w)-/);
  expect(cells[2]?.className).toMatch(/(?:^| )(?:min-w|w)-/);
});
it("keeps the five-column list in a scrollable container wide enough for the condition cell", () => {
  render(<ProductsPresentation rows={[product]} selected={product} onSelect={vi.fn()} />);
  const header = screen.getAllByText("取引条件")[0];
  const headerRow = header.parentElement;
  const table = headerRow?.parentElement;
  const wrapper = table?.parentElement;
  expect(wrapper?.className).toContain("overflow-x-auto");
  expect(table?.className).toMatch(/min-w-\[(\d+(?:\.\d+)?)rem\]/);
  const minWidthRem = Number(table?.className.match(/min-w-\[(\d+(?:\.\d+)?)rem\]/)?.[1]);
  expect(minWidthRem * 16).toBeGreaterThanOrEqual(654);
  expect(table?.contains(header)).toBe(true);
  expect(table?.contains(screen.getAllByText("商品")[0])).toBe(true);
  expect(table?.contains(screen.getAllByText("JAN・店舗内コード")[0])).toBe(true);
  expect(table?.contains(screen.getAllByText("売価")[0])).toBe(true);
  expect(table?.contains(screen.getAllByText("在庫")[0])).toBe(true);
});

it("shows a separate weekly sales bar chart for the last twelve weeks", () => {
  const dailySales = Array.from({ length: 84 }, (_, index) => ({ quantity: Math.floor(index / 7) + 2 }));
  const weeklySales = Array.from({ length: 12 }, (_, weekIndex) => dailySales.slice(weekIndex * 7, weekIndex * 7 + 7).reduce((sum, row) => sum + row.quantity, 0));
  const productWithWeeklySales = { ...product, weeklySales };
  render(<ProductsPresentation rows={[productWithWeeklySales]} selected={productWithWeeklySales} onSelect={vi.fn()} />);
  const chart = screen.getByRole("img", { name: "直近12週の販売数" });
  expect(chart.querySelectorAll("rect")).toHaveLength(12);
  expect(Array.from(chart.querySelectorAll("rect")).map(bar => bar.getAttribute("aria-label"))).toEqual(weeklySales.map(value => `販売数 ${value}`));
});

it("shows twelve weekly labels formatted from their UTC start dates and chart axes", () => {
  const weeklySalesStartDates = ["2026-09-28", "2026-10-05", "2026-10-12", "2026-10-19", "2026-10-26", "2026-11-02", "2026-11-09", "2026-11-16", "2026-11-23", "2026-11-30", "2026-12-07", "2026-12-14"];
  const weeklySales = [3, 3, 4, 11, 0, 7, 8, 11, 10, 13, 12, 31];
  const productWithWeeklySales = { ...product, weeklySales, weeklySalesStartDates };
  render(<ProductsPresentation rows={[productWithWeeklySales]} selected={productWithWeeklySales} onSelect={vi.fn()} />);
  const chart = screen.getByRole("img", { name: "直近12週の販売数" });
  expect(Array.from(chart.querySelectorAll("[aria-label='x-tick']")).map(tick => tick.textContent)).toEqual(weeklySalesStartDates.map(date => `${date.slice(5, 7)}/${date.slice(8, 10)}`));
  expect(chart.querySelectorAll("[aria-label='x-tick']")).toHaveLength(12);
  expect(chart.querySelector("[aria-label='axis-zero']")?.textContent).toBe("0");
  expect(chart.querySelector("[aria-label='axis-max']")?.textContent).toBe("31");
});

it("pins the selected product detail content", () => {
  const selectedProduct = { ...product, stockByStore: [{ storeId: "S-1", storeName: "サンプル店舗A", onHand: 4, targetStock: 6 }] };
  render(<ProductsPresentation rows={[selectedProduct]} selected={selectedProduct} onSelect={vi.fn()} />);
  expect(screen.getByRole("heading", { name: selectedProduct.name })).toBeTruthy();
  expect(screen.getAllByText("店舗在庫")).toHaveLength(1);
  expect(screen.getAllByRole("link", { name: "サンプル店舗A 4点" })).toHaveLength(2);
  expect(screen.getByText("取引条件 新品")).toBeTruthy();
  expect(screen.getByRole("img", { name: "販売数と在庫数" })).toBeTruthy();
});

it("applies the list's minimum width only from the md breakpoint, so a phone keeps the list inside the screen", () => {
  render(<ProductsPresentation rows={[product]} selected={product} onSelect={vi.fn()} />);
  const table = screen.getAllByText("取引条件")[0].parentElement?.parentElement;
  expect(table?.className).toMatch(/(?:^| )md:min-w-\[/);
  expect(table?.className).not.toMatch(/(?:^| )min-w-\[/);
});
it("labels each value cell with its column name so the phone layout reads without the header row", () => {
  render(<ProductsPresentation rows={[product]} selected={product} onSelect={vi.fn()} demandForecast={{ status: "loading" } as never} />);
  const row = document.querySelector("button.grid");
  const cells = Array.from(row?.children ?? []);
  expect(cells[1]?.textContent).toContain("JAN・店舗内コード");
  expect(cells[2]?.textContent).toContain("売価");
  expect(cells[3]?.textContent).toContain("在庫");
  expect(cells[5]?.textContent).toContain("取引条件");
});
it("shows recent four-week sales and the signed change while keeping the trade condition column", () => {
  const rows = [
    { ...product, id: "P-174", recent4WeeksSales: 174, previous4WeeksSales: 174 },
    { ...product, id: "P-210", recent4WeeksSales: 210, previous4WeeksSales: 217 },
    { ...product, id: "P-220", recent4WeeksSales: 220, previous4WeeksSales: 210 },
  ];
  render(<ProductsPresentation rows={rows} selected={rows[1]} onSelect={vi.fn()} demandForecast={{ trend: { state: "noTerm" }, forecast: { annualDaily: null, regularDaily: null, correction: { state: "noData" }, correctedDaily: null } }} />);
  const stockHeader = screen.getAllByText("在庫")[0]!;
  const recentHeader = screen.getAllByText("直近4週販売数")[0]!;
  const conditionHeader = screen.getAllByText("取引条件")[0]!;
  expect(stockHeader.compareDocumentPosition(recentHeader) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(recentHeader.compareDocumentPosition(conditionHeader) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  const firstRow = screen.getAllByRole("button").find(button => button.textContent?.includes("P-174"));
  const secondRow = screen.getAllByRole("button").find(button => button.textContent?.includes("P-210"));
  const thirdRow = screen.getAllByRole("button").find(button => button.textContent?.includes("P-220"));
  expect(firstRow).toBeDefined();
  expect(secondRow).toBeDefined();
  expect(thirdRow).toBeDefined();
  const firstSales = within(firstRow!).getByText("174", { exact: true });
  const firstDifference = within(firstRow!).getByText("0", { exact: true });
  const secondSales = within(secondRow!).getByText("210", { exact: true });
  const secondDifference = within(secondRow!).getByText("-7", { exact: true });
  const thirdSales = within(thirdRow!).getByText("220", { exact: true });
  const thirdDifference = within(thirdRow!).getByText("+10", { exact: true });
  expect(firstSales.compareDocumentPosition(firstDifference) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(secondSales.compareDocumentPosition(secondDifference) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(thirdSales.compareDocumentPosition(thirdDifference) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(firstDifference.tagName).toBe("SPAN");
  expect(secondDifference.tagName).toBe("SPAN");
});

it("places the trend, weekly bars and demand forecast below the existing charts", () => {
  const selected = { ...product, weeklySales: Array.from({ length: 12 }, (_, index) => index + 10), recent4WeeksSales: 210, previous4WeeksSales: 217 };
  render(<ProductsPresentation rows={[selected]} selected={selected} onSelect={vi.fn()} demandForecast={{ trend: { state: "notFetched", term: "サンプル商品A" }, forecast: { annualDaily: 8.0499, regularDaily: null, correction: { state: "noData" }, correctedDaily: null } }} />);
  const existingSalesChart = screen.getByRole("img", { name: "販売数と在庫数" });
  const existingWeeklyChart = screen.getByRole("img", { name: "直近12週の販売数" });
  const trendHeading = screen.getByText("Google トレンド 週次（52週）");
  const weeklyHeading = screen.getByText("直近4週販売数 週次");
  const forecastHeading = screen.getByText("需要予測");
  expect(existingSalesChart.compareDocumentPosition(trendHeading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(existingWeeklyChart.compareDocumentPosition(trendHeading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(trendHeading.compareDocumentPosition(weeklyHeading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(weeklyHeading.compareDocumentPosition(forecastHeading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.getByText("サンプル商品A")).toBeInTheDocument();
  expect(screen.getAllByLabelText(/^直近4週販売数 \d+$/)).toHaveLength(12);
  expect(screen.getByText("8.05")).toBeInTheDocument();
});
it("keeps the product list free of the hidden product id element when the demand forecast is off", () => {
  const { container } = render(<ProductsPresentation rows={[{ ...product, id: "P-1", name: "商品A" }]} selected={{ ...product, id: "P-1", name: "商品A" }} onSelect={vi.fn()} />);
  expect(Array.from(container.querySelectorAll('span[class="hidden"]')).filter((span) => span.textContent === "P-1")).toHaveLength(0);
});
