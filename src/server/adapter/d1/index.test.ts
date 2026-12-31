import { afterEach, describe, expect, it, vi } from "vitest";

import { D1Deps } from "./index";
import { productsAsOf } from "../../usecases/asOfProducts";

type RecordedStatement = {
  sql: string;
  parameters: unknown[];
  bind: (...parameters: unknown[]) => RecordedStatement;
  run: () => Promise<unknown>;
};

describe("D1 stock import writes", () => {
  it("writes the stock snapshot and stock_import_lines record in one batch", async () => {
    const batches: RecordedStatement[][] = [];
    const database = {
      prepare: (sql: string): RecordedStatement => {
        const statement: RecordedStatement = {
          sql,
          parameters: [],
          bind: (...parameters: unknown[]) => {
            statement.parameters = parameters;
            return statement;
          },
          run: async () => ({}),
        };
        return statement;
      },
      batch: async (statements: RecordedStatement[]) => {
        batches.push(statements);
        return [];
      },
    } as unknown as D1Database;

    await new D1Deps(database, "T-STOCK-BATCH-ACCEPTANCE").stock.upsert({
      storeId: "S-STOCK-BATCH-ACCEPTANCE",
      productId: "P-STOCK-BATCH-ACCEPTANCE",
      onHand: 12,
      inTransit: 0,
      onOrder: 0,
      asOf: "2026-12-26",
    });

    expect(batches).toHaveLength(1);
    expect(batches[0]?.map(statement => statement.sql)).toEqual(expect.arrayContaining([
      expect.stringContaining("stock_snapshots"),
      expect.stringContaining("stock_daily"),
      expect.stringContaining("stock_import_lines"),
    ]));
  });
});

describe("D1 product sales reads", () => {
  afterEach(() => vi.useRealTimers());

  const databaseWithSales = () => {
    const product = { id: "P", name: "Product", code: "P", jan: "P", department: "book", condition: "new", price: 100, leadTimeDays: 2, safetyStock: 2, targetStock: 20 };
    const monthlyJson = JSON.stringify([["S", "2026-03", 6], ["S", "2026-12", 9]]);
    const allDays = [["S", "2026-03", "02:6"], ["S", "2026-12", "20:9:900"]];
    const projections: string[] = [];
    const database = {
      prepare: (sql: string) => ({
        bind: () => ({
          all: async () => {
            if (sql.includes("FROM products")) return { results: [product] };
            if (sql.includes("FROM stock_snapshots")) return { results: [{ storeId: "S", productId: "P", onHand: 5, inTransit: 0, onOrder: 0, asOf: "2026-12-20" }] };
            if (sql.includes("FROM product_price_history")) return { results: [] };
            if (sql.includes("FROM sales_product_year_summary")) {
              projections.push(sql);
              return { results: [{ productId: "P", year: "2026", monthlyJson, daysJson: JSON.stringify(sql.includes("CASE WHEN") ? allDays.slice(1) : allDays) }] };
            }
            throw new Error(`Unexpected SQL: ${sql}`);
          },
        }),
      }),
    } as unknown as D1Database;
    return { database, projections };
  };

  it.each([true, false])("uses the configured forecast flag %s for list and detail metrics", async (enabled) => {
    vi.setSystemTime(new Date("2026-12-21T12:00:00Z"));
    const { database } = databaseWithSales();
    const deps = new D1Deps(database, "T", enabled);
    const products = [await deps.products.get("P"), ...(await deps.products.list())];
    for (const product of products) {
      expect(product?.recent4WeeksSales).toBe(enabled ? 9 : undefined);
      expect(product?.previous4WeeksSales).toBe(enabled ? 0 : undefined);
      expect(product?.recentWeeklySales).toEqual(enabled ? [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 9] : undefined);
    }
  });

  it.each(["detail", "list"])("retains older sales after a bounded product %s read", async (read) => {
    vi.setSystemTime(new Date("2026-12-21T12:00:00Z"));
    const { database, projections } = databaseWithSales();
    const deps = new D1Deps(database, "T", true);
    if (read === "detail") await deps.products.get("P");
    else await deps.products.list();
    const sales = await deps.sales.list(undefined, read === "detail" ? "P" : undefined);
    expect(sales).toEqual([
      { storeId: "S", productId: "P", soldOn: "2026-03-02", quantity: 6, amount: null },
      { storeId: "S", productId: "P", soldOn: "2026-12-20", quantity: 9, amount: 900 },
    ]);
    expect(projections).toHaveLength(2);
    expect(await deps.sales.list(undefined, read === "detail" ? "P" : undefined)).toEqual(sales);
    expect(projections).toHaveLength(2);
  });
});


describe("D1 product sales window", () => {
  afterEach(() => vi.useRealTimers());

  const asOf = "2026-12-21";
  const product = { id: "P", name: "Product", code: "P", jan: "P", department: "book", condition: "new", price: 100, leadTimeDays: 2, safetyStock: 2, targetStock: 20 };
  const dates = Array.from({ length: 16 }, (_, index) => new Date(Date.parse(`${asOf}T00:00:00Z`) - index * 7 * 86400000).toISOString().slice(0, 10));
  const monthDays = [...new Set(dates.map(date => date.slice(0, 7)))].map(month => ["S", month, dates.filter(date => date.startsWith(month)).map(date => `${date.slice(8)}:1:100`).join(",")]);
  const monthly = monthDays.map(([, month, days]) => ["S", month, days.split(",").length]);
  const database = {
    prepare: (sql: string) => ({
      bind: (...parameters: unknown[]) => ({
        all: async () => {
          if (sql.includes("FROM products")) return { results: [product] };
          if (sql.includes("FROM stock_snapshots")) return { results: [{ storeId: "S", productId: "P", onHand: 5, inTransit: 0, onOrder: 0, asOf }] };
          if (sql.includes("FROM product_price_history")) return { results: [] };
          if (sql.includes("FROM sales_product_year_summary")) {
            const selected = sql.includes("CASE WHEN") ? monthDays.filter(([, month]) => month >= String(parameters[2]) && month <= String(parameters[3])) : monthDays;
            return { results: [{ productId: "P", year: "2026", monthlyJson: JSON.stringify(monthly), daysJson: JSON.stringify(selected) }] };
          }
          throw new Error(`Unexpected SQL: ${sql}`);
        },
      }),
    }),
  } as unknown as D1Database;

  it.each(["detail", "list", "point-in-time"])("keeps twelve 28-day bars equal for %s", async (read) => {
    vi.setSystemTime(new Date(`${asOf}T12:00:00Z`));
    const deps = new D1Deps(database, "T", true);
    const result = read === "detail" ? await deps.products.get("P")
      : read === "list" ? (await deps.products.list())[0]
        : productsAsOf(await deps.products.listBase(), await deps.stock.list(), await deps.sales.list(), asOf, await deps.sales.list(), asOf, [], [], true)[0];
    expect(result?.recent4WeeksSales).toBe(4);
    expect(result?.previous4WeeksSales).toBe(4);
    expect(result?.recentWeeklySales).toEqual(Array(12).fill(4));
  });

  it.each(["detail", "list"])("preserves the weekly sales and totals for %s", async (read) => {
    vi.setSystemTime(new Date(`${asOf}T12:00:00Z`));
    const deps = new D1Deps(database, "T", true);
    const result = read === "detail" ? await deps.products.get("P") : (await deps.products.list())[0];
    expect(result?.weeklySales).toEqual([0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2]);
    expect(result?.recent4WeeksSales).toBe(4);
    expect(result?.previous4WeeksSales).toBe(4);
  });

  it.each(["detail", "list"])("preserves flag-off product values for %s", async (read) => {
    vi.setSystemTime(new Date(`${asOf}T12:00:00Z`));
    const deps = new D1Deps(database, "T", false);
    const result = read === "detail" ? await deps.products.get("P") : (await deps.products.list())[0];
    expect(result).toMatchObject({ stock: 5, averageDailySales: 16 / 365, sellThroughRate: 16 / 21, weeklySales: [0, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2] });
    expect(result?.recent4WeeksSales).toBeUndefined();
    expect(result?.previous4WeeksSales).toBeUndefined();
    expect(result?.recentWeeklySales).toBeUndefined();
  });
});
