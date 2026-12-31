import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { OutlookTable } from "./OutlookTable";

const rows = [
  {
    id: "household",
    name: "洗剤",
    measure: "household_spending" as const,
    unit: "yen" as const,
    forecastPeriod: "2025-07〜2025-09",
    actualPeriod: "2025-10〜2025-12",
    forecast: 123,
    actual: 148.461,
    asOfActual: 123,
  },
  {
    id: "commercial",
    name: "飲料",
    measure: "store_sales_amount" as const,
    unit: "million_yen" as const,
    forecastPeriod: "2025-07〜2025-09",
    actualPeriod: "2025-10〜2025-12",
    forecast: 100,
    actual: null,
    asOfActual: 100,
  },
];

const renderOutlookTable = (props: Record<string, unknown>) =>
  render(<OutlookTable {...(props as unknown as Parameters<typeof OutlookTable>[0])} />);

describe("OutlookTable", () => {
  it("renders the five time-point columns in the approved order", () => {
    renderOutlookTable({ rows, onSelect: vi.fn(), asOf: "2025-06-30" });

    expect(screen.getAllByRole("columnheader").map((header) => header.textContent)).toEqual([
      "商品",
      "2025-06 実績",
      "予測 2025-07〜2025-09（当時）",
      "実績 2025-10〜2025-12（その後）",
      "差(%)",
    ]);
  });

  it.each([
    {
      id: "household",
      expected: ["洗剤", "123 円", "123", "148", "+20.7"],
    },
    {
      id: "commercial",
      expected: ["飲料", "100 百万円", "100", "−", "−"],
    },
  ])("formats the forecast, actual and difference for $id", ({ expected }) => {
    renderOutlookTable({ rows, onSelect: vi.fn(), asOf: "2025-06-30" });

    const row = screen.getByRole("row", { name: new RegExp(expected[0]) });
    expect(within(row).getAllByRole("cell").map((cell) => cell.textContent)).toEqual(expected);
  });

  it("keeps inventory-only columns out of the time-point list", () => {
    renderOutlookTable({ rows, onSelect: vi.fn(), asOf: "2025-06-30" });

    for (const label of ["売価", "在庫", "取引条件", "JAN・店舗内コード"]) {
      expect(screen.queryByText(label)).not.toBeInTheDocument();
    }
  });

  it("uses the measure-specific label for each product", () => {
    renderOutlookTable({ rows, onSelect: vi.fn(), asOf: "2025-06-30" });

    expect(screen.getByRole("row", { name: /洗剤/ })).toHaveTextContent("円");
    expect(screen.getByRole("row", { name: /洗剤/ })).not.toHaveTextContent("販売額");
    expect(screen.getByRole("row", { name: /飲料/ })).toHaveTextContent("百万円");
    expect(screen.getByRole("row", { name: /飲料/ })).not.toHaveTextContent("支出");
  });

  it("shows the as-of month actual value with the product-specific unit", () => {
    const asOfRows = rows.map((row, index) => ({ ...row, asOfActual: index === 0 ? 436 : 12.5 }));
    renderOutlookTable({ rows: asOfRows, onSelect: vi.fn(), asOf: "2025-06-30" });

    expect(screen.getByRole("columnheader", { name: "2025-06 実績" })).toBeInTheDocument();
    expect(screen.getByRole("row", { name: /洗剤/ })).toHaveTextContent("436 円");
    expect(screen.getByRole("row", { name: /飲料/ })).toHaveTextContent("12.5 百万円");
    expect(screen.getByRole("row", { name: /洗剤/ })).not.toHaveTextContent("支出");
    expect(screen.getByRole("row", { name: /飲料/ })).not.toHaveTextContent("販売額");
  });

  it("shows a dash with the unit for the as-of actual when the time point has no record", () => {
    const noRecordRow = { ...rows[1]!, asOfActual: null, forecast: 0, actual: null };
    renderOutlookTable({ rows: [noRecordRow], onSelect: vi.fn(), asOf: "2025-06-30" });

    const cells = within(screen.getByRole("row", { name: /飲料/ })).getAllByRole("cell");
    expect(cells.map((cell) => cell.textContent)).toEqual([
      "飲料",
      "− 百万円",
      "0",
      "−",
      "−",
    ]);
  });
});
