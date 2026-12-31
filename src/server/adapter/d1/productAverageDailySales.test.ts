import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";
import { D1Deps } from "./index";

describe("D1 product average daily sales", () => {
  afterEach(() => vi.useRealTimers());

  it.each(["list", "detail"])("uses the 365 days ending today for the %s read when stock is older", async (read) => {
    vi.setSystemTime(new Date("2026-12-21T12:00:00.000Z"));
    const sqlite = new DatabaseSync(":memory:");
    try {
      sqlite.exec(`
        CREATE TABLE products(id TEXT,name TEXT,code TEXT,jan TEXT,department TEXT,condition TEXT,price REAL,lead_time_days INTEGER,safety_stock REAL,target_stock REAL,net_trend_term TEXT,trade_term TEXT,return_deadline TEXT,market_price REAL,market_source TEXT,market_date TEXT,tenant_id TEXT);
        CREATE TABLE stock_snapshots(store_id TEXT,product_id TEXT,on_hand REAL,in_transit REAL,on_order REAL,as_of TEXT,tenant_id TEXT);
        CREATE TABLE product_price_history(product_id TEXT,price REAL,changed_at TEXT);
        CREATE TABLE sales_product_year_summary(product_id TEXT,year TEXT,tenant_id TEXT,monthly_json TEXT,days_json TEXT);
        INSERT INTO products(id,name,code,jan,department,condition,price,lead_time_days,safety_stock,target_stock,tenant_id) VALUES('P','Product','P','P','book','new',100,2,2,20,'T');
        INSERT INTO stock_snapshots VALUES('S','P',5,0,0,'2026-11-21','T');
      `);
      sqlite.prepare("INSERT INTO sales_product_year_summary VALUES(?,?,?,?,?)").run(
        "P", "2026", "T",
        JSON.stringify([["S", "2026-11", 67], ["S", "2026-12", 25]]),
        JSON.stringify([["S", "2026-11", "10:20,23:30,24:17"], ["S", "2026-12", "21:25"]]),
      );
      const statement = (sql: string, parameters: (string | number | null)[] = []): D1PreparedStatement => ({
        bind: (...values: (string | number | null)[]) => statement(sql, values),
        all: async () => ({ results: sqlite.prepare(sql).all(...parameters) }),
        first: async () => sqlite.prepare(sql).get(...parameters) ?? null,
        run: async () => sqlite.prepare(sql).run(...parameters),
      }) as unknown as D1PreparedStatement;
      const database = { prepare: statement, batch: async (statements: D1PreparedStatement[]) => {
        const results = [];
        for (const current of statements) results.push(await current.run());
        return results;
      } } as unknown as D1Database;
      const deps = new D1Deps(database, "T", true);
      const product = read === "list" ? (await deps.products.list())[0] : await deps.products.get("P");
      expect(product?.averageDailySales).toBe((20 + 30 + 17 + 25) / 365);
    } finally {
      sqlite.close();
    }
  });
});
