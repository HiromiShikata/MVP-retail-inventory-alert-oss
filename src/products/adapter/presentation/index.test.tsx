import { cleanup, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import ProductsPresentation from "./index";
import { outlookFor, outlookPointsFor } from "../../../server/domain/amountOutlook";
import type { ProductAmountOutlookState } from "../repository/useAmountOutlook";
const product = { id: "P", name: "トレカ 拡張パック 星の守護者", jan: "J", code: "C", department: "book", condition: "new", price: 100, stock: 2, leadTimeDays: 1, safetyStock: 1, targetStock: 3, monthlySales: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], salesMonths: Array.from({ length: 12 }, (_, index) => `2026-${String(index + 1).padStart(2, "0")}`) };
const outlookRows = [
  { period: "2025-06", value: 436 },
  { period: "2025-07", value: 440 },
  { period: "2025-08", value: 450 },
  { period: "2025-09", value: 470 },
];
const selectedOutlook = {
  status: "loaded" as const,
  view: {
    productId: product.id,
    measure: "household_spending" as const,
    unit: "yen" as const,
    asOf: "2025-06-30",
    outlook: outlookFor(outlookRows, "2025-06-30"),
    points: outlookPointsFor(outlookRows, "2025-06-30"),
  },
} satisfies ProductAmountOutlookState;
describe("product presentation", () => it("lets names wrap inside their own cell and exposes sales/stock chart series, axes and line legend samples", () => {
  render(<ProductsPresentation rows={[product]} selected={product} onSelect={vi.fn()} timePointEnabled={true} />);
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
it("gives the product name its own minimum-width cell and keeps JAN and store code together", () => {
  render(<ProductsPresentation rows={[product]} selected={product} onSelect={vi.fn()} timePointEnabled={true} />);
  const row = screen.getAllByRole("button").find(button => button.textContent?.includes(product.name));
  expect(row?.children[0].className).toMatch(/(?:min-w-|w-)/);
  expect(row?.children[1].className).toMatch(/whitespace-nowrap/);
});
it("fits all nine product columns inside the list panel", () => {
  render(<ProductsPresentation rows={[product]} selected={product} onSelect={vi.fn()} timePointEnabled={true} />);
  const row = screen.getAllByRole("button").find(button => button.textContent?.includes(product.name));
  expect(row?.className).toContain("grid-cols-[minmax(0,1.8fr)_minmax(120px,1fr)_70px_60px_70px_100px_100px_100px_40px]");
  expect(row?.className).not.toContain("minmax(22rem");
  expect(row?.children).toHaveLength(9);
});
it("gives the JAN, price, and product name cells independent width constraints", () => {
  render(<ProductsPresentation rows={[product]} selected={product} onSelect={vi.fn()} timePointEnabled={true} />);
  const row = screen.getAllByRole("button").find(button => button.textContent?.includes(product.name));
  const cells = Array.from(row?.children ?? []);
  expect(cells[0]?.className).toMatch(/(?:^| )(?:min-w|w)-/);
  expect(cells[1]?.className).toMatch(/(?:^| )(?:min-w|w)-/);
  expect(cells[2]?.className).toMatch(/(?:^| )(?:min-w|w)-/);
});
it("renders the nine-column list with mobile labels in every product cell", () => {
  const secondProduct = { ...product, id: "P-2", name: "トレカ 拡張パック 星の守護者 2" };
  render(<ProductsPresentation rows={[product, secondProduct]} selected={product} onSelect={vi.fn()} timePointEnabled={true} />);
  const labels = [
    "商品",
    "JAN・店舗内コード",
    "売価",
    "在庫",
    "取引条件",
    "直近の実績",
    "予測（次の3か月）",
    "その後の実績（3か月）",
    "差(%)",
  ];
  const headerRow = screen.getAllByText(labels[0])[0].parentElement;
  const productRows = screen.getAllByRole("button");
  expect(headerRow?.children).toHaveLength(labels.length);
  expect(Array.from(headerRow?.children ?? []).map((cell) => cell.textContent)).toEqual(labels);
  expect(productRows).toHaveLength(2);
  for (const row of productRows) {
    const cells = Array.from(row.children);
    expect(cells).toHaveLength(labels.length);
    expect(cells.map((cell) => cell.querySelector("span")?.textContent)).toEqual(labels);
    expect(cells.every((cell) => Array.from(cell.children).some((child) => child.classList.contains("md:hidden")))).toBe(true);
  }
});

it("shows a separate weekly sales bar chart for the last twelve weeks", () => {
  const dailySales = Array.from({ length: 84 }, (_, index) => ({ quantity: Math.floor(index / 7) + 2 }));
  const weeklySales = Array.from({ length: 12 }, (_, weekIndex) => dailySales.slice(weekIndex * 7, weekIndex * 7 + 7).reduce((sum, row) => sum + row.quantity, 0));
  const productWithWeeklySales = { ...product, weeklySales };
  render(<ProductsPresentation rows={[productWithWeeklySales]} selected={productWithWeeklySales} onSelect={vi.fn()} timePointEnabled={true} />);
  const chart = screen.getByRole("img", { name: "直近12週の販売数" });
  expect(chart.querySelectorAll("rect")).toHaveLength(12);
  expect(Array.from(chart.querySelectorAll("rect")).map(bar => bar.getAttribute("aria-label"))).toEqual(weeklySales.map(value => `販売数 ${value}`));
});

it("shows twelve weekly labels formatted from their UTC start dates and chart axes", () => {
  const weeklySalesStartDates = ["2026-09-28", "2026-10-05", "2026-10-12", "2026-10-19", "2026-10-26", "2026-11-02", "2026-11-09", "2026-11-16", "2026-11-23", "2026-11-30", "2026-12-07", "2026-12-14"];
  const weeklySales = [3, 3, 4, 11, 0, 7, 8, 11, 10, 13, 12, 31];
  const productWithWeeklySales = { ...product, weeklySales, weeklySalesStartDates };
  render(<ProductsPresentation rows={[productWithWeeklySales]} selected={productWithWeeklySales} onSelect={vi.fn()} timePointEnabled={true} />);
  const chart = screen.getByRole("img", { name: "直近12週の販売数" });
  expect(Array.from(chart.querySelectorAll("[aria-label='x-tick']")).map(tick => tick.textContent)).toEqual(weeklySalesStartDates.map(date => `${date.slice(5, 7)}/${date.slice(8, 10)}`));
  expect(chart.querySelectorAll("[aria-label='x-tick']")).toHaveLength(12);
  expect(chart.querySelector("[aria-label='axis-zero']")?.textContent).toBe("0");
  expect(chart.querySelector("[aria-label='axis-max']")?.textContent).toBe("31");
});

it("pins the selected product detail content", () => {
  const selectedProduct = { ...product, stockByStore: [{ storeId: "S-1", onHand: 4, targetStock: 6 }] };
  render(<ProductsPresentation rows={[selectedProduct]} selected={selectedProduct} onSelect={vi.fn()} timePointEnabled={true} />);
  expect(screen.getByRole("heading", { name: selectedProduct.name })).toBeTruthy();
  expect(screen.getAllByText("店舗在庫")).toHaveLength(2);
  expect(screen.getByRole("link", { name: "S-1 · 4点" })).toBeTruthy();
  expect(screen.getByText("取引条件 新品")).toBeTruthy();
  expect(screen.getByRole("img", { name: "販売数と在庫数" })).toBeTruthy();
});

it("aligns the nine-column header and product rows without a fixed minimum width", () => {
  const secondProduct = { ...product, id: "P-2", name: "トレカ 拡張パック 星の守護者 2" };
  render(<ProductsPresentation rows={[product, secondProduct]} selected={product} onSelect={vi.fn()} timePointEnabled={true} />);
  const headerRow = screen.getAllByText("商品")[0].parentElement;
  const productRows = screen.getAllByRole("button");
  const gridTemplateClass = (element: Element | null) => Array.from(element?.classList ?? []).find((className) => className.startsWith("md:grid-cols-"));
  expect(headerRow?.children).toHaveLength(9);
  expect(productRows).toHaveLength(2);
  for (const productRow of productRows) {
    expect(productRow.children).toHaveLength(9);
    expect(gridTemplateClass(headerRow)).toBe(gridTemplateClass(productRow));
    expect(Array.from(productRow.children).every((cell) => Array.from(cell.children).some((child) => child.classList.contains("md:hidden")))).toBe(true);
  }
});
it("labels each value cell with its column name so the phone layout reads without the header row", () => {
  render(<ProductsPresentation rows={[product]} selected={product} onSelect={vi.fn()} timePointEnabled={true} />);
  const row = document.querySelector("button.grid");
  const cells = Array.from(row?.children ?? []);
  expect(cells[1]?.textContent).toContain("JAN・店舗内コード");
  expect(cells[2]?.textContent).toContain("売価");
  expect(cells[3]?.textContent).toContain("在庫");
  expect(cells[4]?.textContent).toContain("取引条件");
});
it("keeps the latest list in the origin side-by-side layout when the flag is off", () => {
  render(<ProductsPresentation rows={[product]} selected={product} onSelect={vi.fn()} timePointEnabled={false} />);
  expect(document.querySelector(".md\\:min-w-\\[75rem\\]")).toBeTruthy();
  expect(screen.queryByRole("table")).not.toBeInTheDocument();
});
it("renders the origin latest outlook when the flag is off and the time-point detail when it is on", () => {
  render(
    <ProductsPresentation
      rows={[product]}
      selected={product}
      selectedOutlook={selectedOutlook}
      onSelect={vi.fn()}
      timePointEnabled={false}
    />,
  );
  expect(screen.getByRole("region", { name: "予測と実績" })).toBeInTheDocument();
  expect(screen.getByText("実績（時点まで）")).toBeInTheDocument();
  expect(screen.queryByRole("region", { name: "商品詳細" })).not.toBeInTheDocument();

  cleanup();
  render(
    <ProductsPresentation
      rows={[product]}
      selected={product}
      selectedOutlook={selectedOutlook}
      onSelect={vi.fn()}
      timePointEnabled
    />,
  );
  expect(screen.getByRole("columnheader", { name: "期間" })).toBeInTheDocument();
});
