/** @vitest-environment node */
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";
import { D1Deps } from "../d1/index";
import { scopeDeps } from "./scopedDeps";
import type { AccessContext } from "../../usecases/accessContext";
import type { Product } from "../../domain/types";
import salesAmountMigration from "../../../../migrations/0020_sales_monthly_amount.sql?raw";

const placement: AccessContext["placement"] = {
  storeNodeIds: new Map([["S1", "X"], ["S2", "Y"]]),
  departmentNodeIds: new Map([
    ["S1", new Map([["stationery", "X1"]])],
    ["S2", new Map([["stationery", "Y1"], ["book", "Y2"]])],
  ]),
};

const accessWith = (visibleNodeIds: string[], roleId = "scoped-admin"): AccessContext => ({
  user: { id: "user", displayName: "User", roleId, roleName: "Scoped admin" },
  permissions: [],
  tenantId: "T",
  visibleNodeIds: new Set(visibleNodeIds),
  placement,
});

const withSeededDatabase = async (run: (deps: D1Deps) => Promise<void>) => {
  const sqlite = new DatabaseSync(":memory:");
  try {
    sqlite.exec(`
      CREATE TABLE products(id TEXT,name TEXT,code TEXT,jan TEXT,department TEXT,condition TEXT,price REAL,lead_time_days INTEGER,safety_stock REAL,target_stock REAL,net_trend_term TEXT,trade_term TEXT,return_deadline TEXT,market_price REAL,market_source TEXT,market_date TEXT,tenant_id TEXT);
      CREATE TABLE stock_snapshots(store_id TEXT,product_id TEXT,on_hand REAL,in_transit REAL,on_order REAL,as_of TEXT,tenant_id TEXT);
      CREATE TABLE product_price_history(product_id TEXT,price REAL,changed_at TEXT);
      CREATE TABLE sales_product_year_summary(product_id TEXT,year TEXT,tenant_id TEXT,monthly_json TEXT,days_json TEXT);
      ${salesAmountMigration}
      INSERT INTO products(id,name,code,jan,department,condition,price,lead_time_days,safety_stock,target_stock,tenant_id) VALUES('P','Product','P','P','stationery','new',100,2,2,20,'T');
      INSERT INTO stock_snapshots VALUES('S1','P',5,0,0,'2026-12-20','T');
      INSERT INTO stock_snapshots VALUES('S2','P',7,0,0,'2026-12-20','T');
    `);
    sqlite.prepare("INSERT INTO sales_product_year_summary VALUES(?,?,?,?,?)").run(
      "P", "2026", "T",
      JSON.stringify([["S1", "2026-11", 10], ["S1", "2026-12", 4], ["S2", "2026-11", 100], ["S2", "2026-12", 50]]),
      JSON.stringify([]),
    );
    const statement = (sql: string, parameters: (string | number | null)[] = []): D1PreparedStatement => ({
      bind: (...values: (string | number | null)[]) => statement(sql, values),
      all: async () => ({ results: sqlite.prepare(sql).all(...parameters) }),
      first: async () => sqlite.prepare(sql).get(...parameters) ?? null,
      run: async () => {
        sqlite.prepare(sql).run(...parameters);
        return { success: true, results: [] };
      },
      raw: async () => sqlite.prepare(sql).all(...parameters).map((row) => Object.values(row)),
    }) as unknown as D1PreparedStatement;
    const database = {
      prepare: statement,
      batch: async (statements: D1PreparedStatement[]) => {
        const results = [];
        for (const current of statements) results.push(await current.run());
        return results;
      },
    } as unknown as D1Database;
    await run(new D1Deps(database, "T", true));
  } finally {
    sqlite.close();
  }
};

const totalOf = (values: number[] | undefined) => (values ?? []).reduce((sum, value) => sum + value, 0);

type Case = {
  name: string;
  access: AccessContext;
  read: "get" | "list";
  storeId?: string;
  expectedStock: number;
  expectedSales: number;
};

const cases: Case[] = [
  {
    name: "limited user sees S1 through department A and S2 only through department B (get)",
    access: accessWith(["X1", "Y2"]),
    read: "get",
    expectedStock: 5,
    expectedSales: 14,
  },
  {
    name: "limited user sees S1 through department A and S2 only through department B (list)",
    access: accessWith(["X1", "Y2"]),
    read: "list",
    expectedStock: 5,
    expectedSales: 14,
  },
  {
    name: "limited user sees S1 through department A and S2 only through department B (list filtered to S1)",
    access: accessWith(["X1", "Y2"]),
    read: "list",
    storeId: "S1",
    expectedStock: 5,
    expectedSales: 14,
  },
  {
    name: "limited user sees S1 through department A and S2 only through department B (list filtered to S2)",
    access: accessWith(["X1", "Y2"]),
    read: "list",
    storeId: "S2",
    expectedStock: 0,
    expectedSales: 0,
  },
  {
    name: "user with department A visible in both stores sees both stores (get)",
    access: accessWith(["X1", "Y1"]),
    read: "get",
    expectedStock: 12,
    expectedSales: 164,
  },
  {
    name: "user with department A visible in both stores sees both stores (list)",
    access: accessWith(["X1", "Y1"]),
    read: "list",
    expectedStock: 12,
    expectedSales: 164,
  },
  {
    name: "user with department A visible in both stores sees both stores (list filtered to S2)",
    access: accessWith(["X1", "Y1"]),
    read: "list",
    storeId: "S2",
    expectedStock: 7,
    expectedSales: 150,
  },
  {
    name: "owner sees every store (get)",
    access: accessWith([], "owner"),
    read: "get",
    expectedStock: 12,
    expectedSales: 164,
  },
  {
    name: "owner sees every store (list)",
    access: accessWith([], "owner"),
    read: "list",
    expectedStock: 12,
    expectedSales: 164,
  },
];

describe("scoped product aggregates over the D1 adapter", () => {
  afterEach(() => vi.useRealTimers());

  it("returns only the stock and sales of stores the user can see for the product", async () => {
    vi.setSystemTime(new Date("2026-12-21T12:00:00.000Z"));
    const actual: { case: string; stock: number; sales: number }[] = [];
    for (const testCase of cases) {
      await withSeededDatabase(async (deps) => {
        const scoped = scopeDeps(deps, testCase.access);
        const product: Product | undefined =
          testCase.read === "get"
            ? await scoped.products.get("P")
            : (await scoped.products.list(testCase.storeId)).find((row) => row.id === "P");
        actual.push({ case: testCase.name, stock: product?.stock ?? 0, sales: totalOf(product?.monthlySales) });
      });
    }
    expect(actual).toEqual(cases.map((testCase) => ({ case: testCase.name, stock: testCase.expectedStock, sales: testCase.expectedSales })));
  });
});
