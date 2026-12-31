import { describe, expect, it } from "vitest";

import { D1Deps } from "./index";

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
