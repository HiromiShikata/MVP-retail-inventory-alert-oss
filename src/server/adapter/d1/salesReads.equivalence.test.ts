import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { demandRowsOfWeeklySales, type DemandWeeklyRow } from "../../domain/demandPlanning";
import { D1Deps } from "./index";
import weeklyMigration from "../../../../migrations/0032_sales_product_year_weeks.sql?raw";

const sourceRows: DemandWeeklyRow[] = [
  {
    productId: "P-LEAP",
    year: "2024",
    weeksJson: JSON.stringify([["S", [[8, [1, 2, 3, 4, 5, 6, 7], [28, 0, 18, 4]]]]]),
  },
  {
    productId: "P",
    year: "2025",
    weeksJson: JSON.stringify([["S-B", [[52, [0.1, 0.2, 0.3, null, null, null, null], [0.6, 0, 0, null]]]]]),
  },
  {
    productId: "P",
    year: "2026",
    weeksJson: JSON.stringify([
      ["S-B", [
        [0, [null, null, null, 0.1, 0.2, null, 0.3], [0.6, 3, 0, null]],
        [1, [1e16, 1, -1e16, 0.1, 0.2, 0.3, null], [1.6, 0, 0, null]],
        [2, [null, null, null, 2.25, null, null, null], [2.25, 3, 0, null]],
        [3, [0, null, null, null, null, null, null], [0, 0, 0, null]],
        [4, [1, 1, 1, 1, 1, null, 2.25], [7.25, 0, 2.25, 6]],
        [5, [1, 2, null, 3, null, 4, null], [100, 160, null, null, null, 400, null], [10, 0, 0, null]],
      ]],
      ["S-A", [[1, [0.1, 0.2, 0.3, null, null, null, null], [0.6, 0, 0, null]]]],
    ]),
  },
  {
    productId: "P-LEGACY",
    year: "2026",
    weeksJson: JSON.stringify([["S", "2026-01-05", [1, null, 2, null, 3, null, 4], [100, null, 200, null, 300, null, 400]]]),
  },
];

describe("D1 compact weekly sales projection", () => {
  it.each(["2024-02-29", "2024-03-03", "2025-02-28", "2026-01-04", "2026-01-06", "2026-01-31", "2026-02-01", "2026-02-05", "2026-02-20", "2026-12-21", "2027-01-01"])("preserves every demand value at %s", async (asOf) => {
    const sqlite = new DatabaseSync(":memory:");
    const projected: DemandWeeklyRow[] = [];
    try {
      sqlite.exec("CREATE TABLE sales_product_year(product_id TEXT,year TEXT,tenant_id TEXT,quantity_total REAL,daily_json TEXT)");
      for (const row of sourceRows) {
        const daily: { storeId: string; productId: string; soldOn: string; quantity: number; amount: number | null }[] = [];
        const addWeek = (storeId: string, start: Date, quantities: (number | null)[], amounts: (number | null)[] | null) => {
          for (let index = 0; index < 7; index++) {
            const soldOn = new Date(start.getTime() + index * 86400000).toISOString().slice(0, 10);
            const quantity = quantities[index];
            if (quantity !== null && quantity !== undefined && soldOn.startsWith(row.year!)) daily.push({ storeId, productId: row.productId, soldOn, quantity, amount: amounts?.[index] ?? null });
          }
        };
        for (const group of JSON.parse(row.weeksJson) as [string, unknown, unknown, unknown][]) {
          if (typeof group[1] === "string") addWeek(group[0], new Date(`${group[1]}T00:00:00Z`), group[2] as (number | null)[], group[3] as (number | null)[]);
          else for (const [offset, quantities, amountsOrSummary] of group[1] as [number, (number | null)[], (number | null)[]][]) {
            const first = new Date(`${row.year}-01-01T00:00:00Z`);
            first.setUTCDate(first.getUTCDate() - (first.getUTCDay() + 6) % 7 + offset * 7);
            addWeek(group[0], first, quantities, amountsOrSummary.length === 7 ? amountsOrSummary : null);
          }
        }
        sqlite.prepare("INSERT INTO sales_product_year VALUES(?,?,?,?,?)").run(row.productId, row.year!, "T", daily.reduce((sum, sale) => sum + sale.quantity, 0), JSON.stringify(daily));
      }
      sqlite.exec(weeklyMigration);
      sqlite.exec(weeklyMigration);
      const legacy = sourceRows.find((row) => row.productId === "P-LEGACY")!;
      sqlite.prepare("UPDATE sales_product_year_weeks SET weeks_json=?,window_weeks_json=NULL WHERE product_id=?").run(legacy.weeksJson, legacy.productId);
      const rawRows = sqlite.prepare("SELECT product_id productId,year,weeks_json weeksJson FROM sales_product_year_weeks ORDER BY product_id,year").all() as DemandWeeklyRow[];
      const database = { prepare: (sql: string) => ({ bind: (...parameters: (string | number | null)[]) => ({ all: async () => {
        const results = sqlite.prepare(sql).all(...parameters) as DemandWeeklyRow[];
        projected.push(...results);
        return { results };
      } }) }) } as unknown as D1Database;
      const expected = demandRowsOfWeeklySales(rawRows, asOf);
      expect(await new D1Deps(database, "T", true).sales.listDemandSales(asOf)).toEqual(expected);
      if (asOf >= "2026-01-01") expect(projected.find((row) => row.productId === "P-LEGACY")?.weeksJson).toBe(sourceRows.find((row) => row.productId === "P-LEGACY")!.weeksJson);
      if (asOf === "2026-02-20") {
        const originalLength = rawRows.filter((row) => row.year === "2025" || row.year === "2026").reduce((sum, row) => sum + row.weeksJson.length, 0);
        expect(projected.reduce((sum, row) => sum + row.weeksJson.length, 0)).toBeLessThan(originalLength);
        const weeks = JSON.parse(projected.find((row) => row.productId === "P" && row.year === "2026")!.weeksJson) as [string, unknown[][]][];
        expect(weeks.some(([, entries]) => entries.some((entry) => typeof entry[1] === "number"))).toBe(true);
      }
    } finally {
      sqlite.close();
    }
  });

  it("rebuilds the same raw and window projections after a same-day overwrite", async () => {
    const sqlite = new DatabaseSync(":memory:");
    try {
      sqlite.exec(`
        CREATE TABLE sales_daily(store_id TEXT,product_id TEXT,sold_on TEXT,quantity REAL,amount REAL,tenant_id TEXT,PRIMARY KEY(store_id,product_id,sold_on));
        CREATE TABLE sales_daily_weekday(store_id TEXT,product_id TEXT,sold_on TEXT,quantity REAL,amount REAL,tenant_id TEXT,PRIMARY KEY(store_id,product_id,sold_on));
        CREATE TABLE sales_product_year(product_id TEXT,year TEXT,tenant_id TEXT,quantity_total REAL,daily_json TEXT,PRIMARY KEY(product_id,year,tenant_id));
        CREATE TABLE sales_product_year_summary(product_id TEXT,year TEXT,tenant_id TEXT,monthly_json TEXT,days_json TEXT,PRIMARY KEY(product_id,year,tenant_id));
        CREATE TABLE sales_product_month_days(tenant_id TEXT,month TEXT,product_id TEXT,days_json TEXT,PRIMARY KEY(tenant_id,month,product_id));
        CREATE TABLE sales_daily_imports(tenant_id TEXT,store_id TEXT,product_id TEXT,PRIMARY KEY(tenant_id,store_id,product_id));
      `);
      sqlite.exec(weeklyMigration);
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
      for (const quantity of [2, 9]) {
        await deps.sales.upsert({ storeId: "S", productId: "P", soldOn: "2026-01-05", quantity, amount: null });
        const stored = sqlite.prepare("SELECT weeks_json,window_weeks_json FROM sales_product_year_weeks WHERE product_id='P'").get() as { weeks_json: string; window_weeks_json: string | null };
        expect(stored.window_weeks_json).not.toBeNull();
        const raw = [{ productId: "P", year: "2026", weeksJson: stored.weeks_json }];
        const demand = await deps.sales.listDemandSales("2026-02-20");
        expect(demand).toEqual(demandRowsOfWeeklySales(raw, "2026-02-20"));
        expect(demand.reduce((sum, row) => sum + row.quantity, 0)).toBe(quantity);
        sqlite.exec(weeklyMigration);
        expect(sqlite.prepare("SELECT weeks_json,window_weeks_json FROM sales_product_year_weeks WHERE product_id='P'").get()).toEqual(stored);
      }
    } finally {
      sqlite.close();
    }
  });
});
