/** @vitest-environment node */
import { describe, expect, it } from "vitest";
import type { Alert, Product, Sale, Stock } from "../../domain/types";
import { demandRowsOf } from "../../domain/demandPlanning";
import { MemoryDeps } from "./index";

const product: Product = {
  id: "P-1",
  name: "Product 1",
  code: "C-1",
  jan: "J-1",
  department: "books",
  condition: "new",
  price: 1000,
  leadTimeDays: 3,
  safetyStock: 2,
  targetStock: 8,
};

const productWithMetrics: Product = {
  ...product,
  monthlySales: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 5],
  salesMonths: [
    "2026-01",
    "2026-02",
    "2026-03",
    "2026-04",
    "2026-05",
    "2026-06",
    "2026-07",
    "2026-08",
    "2026-09",
    "2026-10",
    "2026-11",
    "2026-12",
  ],
  averageDailySales: 5 / 365,
  sellThroughRate: 5 / 15,
  stockByStore: [
    { storeId: "S-1", onHand: 10, targetStock: 8 },
    { storeId: "S-2", onHand: 0, targetStock: 8 },
  ],
};

const stock = (storeId: string, productId: string, onHand: number): Stock => ({
  storeId,
  productId,
  onHand,
  inTransit: 0,
  onOrder: 0,
  asOf: "2026-12-20",
});

const sale = (storeId: string, productId: string, quantity: number): Sale => ({
  storeId,
  productId,
  soldOn: "2026-12-01",
  quantity,
});

describe("MemoryDeps", () => {
  it("lists demand sales with as-of-day sales excluded from the recent four-week window", async () => {
    const deps = new MemoryDeps();
    const asOfDate = "2026-12-28";
    const sales: Sale[] = [
      { storeId: "S-1", productId: "P-1", soldOn: "2026-12-27", quantity: 2 },
      { storeId: "S-1", productId: "P-1", soldOn: asOfDate, quantity: 9 },
    ];
    deps.salesData.push(...sales);

    const demandRows = await deps.sales.listDemandSales(asOfDate);

    expect(demandRows).toEqual(demandRowsOf(sales, asOfDate, true));
    expect(demandRows.reduce((total, row) => total + row.recent4, 0)).toBe(2);
  });

  it("returns base products without metric fields", async () => {
    const deps = new MemoryDeps();
    deps.productsData.push(product);

    expect(await deps.products.listBase()).toEqual([product]);
    expect(Object.keys((await deps.products.listBase())[0])).toEqual([
      "id",
      "name",
      "code",
      "jan",
      "department",
      "condition",
      "price",
      "leadTimeDays",
      "safetyStock",
      "targetStock",
    ]);
  });

  it("returns products with metrics and gets the same product", async () => {
    const deps = new MemoryDeps();
    deps.productsData.push(productWithMetrics);
    deps.stocks.push(stock("S-1", "P-1", 10), stock("S-2", "P-1", 0));
    deps.salesData.push(sale("S-1", "P-1", 5));

    expect(await deps.products.list()).toEqual([productWithMetrics]);
    expect(await deps.products.get("P-1")).toEqual(productWithMetrics);
    expect((await deps.products.list())[0]).toMatchObject({
      monthlySales: productWithMetrics.monthlySales,
      salesMonths: productWithMetrics.salesMonths,
      averageDailySales: productWithMetrics.averageDailySales,
      sellThroughRate: productWithMetrics.sellThroughRate,
      stockByStore: productWithMetrics.stockByStore,
    });
  });

  it.each([
    ["stock", "S-1", undefined, [stock("S-1", "P-1", 10)]],
    ["stock", undefined, "P-2", [stock("S-2", "P-2", 4)]],
    ["sales", "S-1", "P-1", [sale("S-1", "P-1", 5)]],
  ] as const)("filters %s by store and product", async (kind, storeId, productId, expected) => {
    const deps = new MemoryDeps();
    deps.stocks.push(stock("S-1", "P-1", 10), stock("S-2", "P-2", 4));
    deps.salesData.push(sale("S-1", "P-1", 5), sale("S-2", "P-2", 7));

    const rows = kind === "stock"
      ? await deps.stock.list(storeId, productId)
      : await deps.sales.list(storeId, productId);
    expect(rows).toEqual(expected);
  });

  it("filters alerts by store", async () => {
    const deps = new MemoryDeps();
    const alerts: Alert[] = [
      { id: "A-1", kind: "shortage-risk", productId: "P-1", storeId: "S-1", status: "未対応", createdAt: "2026-12-20T00:00:00Z" },
      { id: "A-2", kind: "stagnation", productId: "P-1", storeId: "S-2", status: "対応中", createdAt: "2026-12-20T00:00:00Z" },
    ];
    deps.alertsData.push(...alerts);

    expect(await deps.alerts.list("S-1")).toEqual([alerts[0]]);
  });

  it("lists the order history it was seeded with", async () => {
    const deps = new MemoryDeps();
    const history = [
      {
        productId: "P-1",
        supplier: "仕入先A",
        orderedAt: "2026-12-01T00:00:00Z",
        receivedOn: "2026-12-05",
      },
    ];
    deps.historyData.push(...history);

    expect(await deps.orderHistory.list()).toEqual(history);
  });
});
