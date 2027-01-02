import type { ActionLogRepository, Deps, ImportLineWrite, IsStoreProductVisible, OrderHistory, MonthlySale, StoreWithOrgUnit, SalesAmountRow, StockImportLine } from "../../usecases/ports";
import { D1ActionLog } from "./actionLog";
import type {
  Store,
  Product,
  Stock,
  Sale,
  Alert,
  Order,
  OrderLine,
  Voucher,
  VoucherLine,
} from "../../domain/types";
import type { OrgUnit } from "../../domain/orgTree";
import type { PurchaseCost } from "../../domain/purchaseCost";
import { productMetrics } from "../../domain/productMetrics";
import { recentSalesWindowBounds } from "../../domain/salesWindow";

import type { GoogleTrendsRepository, NetTrendRepository } from "../../usecases/ports";
import { D1GoogleTrendsRepository } from "./googleTrends";
import type { PurchaseReceipt } from "../../../domain/storeProductStock";
import type { StockMovement } from "../../domain/stockMovements";
import type { StockCount, StockDay, StockoutDay } from "../../domain/stockHistory";
import { demandRowsOfWeeklySales, type DemandRow } from "../../domain/demandPlanning";
import type { Department } from "../../../domain/entities";
import { WikimediaPageviews } from "../wikimedia/WikimediaPageviews";
import { BlueskyPosts } from "../bluesky/BlueskyPosts";
const departmentNames: Record<string, string> = {
  book: "本・コミック",
  magazine: "本・コミック",
  goods: "グッズ",
  hobby: "ホビー",
  stationery: "文具",
  "trading-card": "トレカ（新品）",
  game: "ゲーム（新品）",
  cd: "CD・DVD",
  gashapon: "ガシャポン",
};
const inScope = (storeId: string, productId: string, isStoreProductVisible?: IsStoreProductVisible) =>
  !isStoreProductVisible || isStoreProductVisible(storeId, productId);
const groupBy = <T>(rows: readonly T[], keyOf: (row: T) => string) => {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const key = keyOf(row);
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  return groups;
};
const stockForProduct = (productId: string, stocks: readonly Stock[]) =>
  stocks
    .filter((x) => x.productId === productId)
    .reduce((sum, x) => sum + x.onHand, 0);
const encodeFile = (body: ArrayBuffer) =>
  btoa(
    Array.from(new Uint8Array(body), (byte) => String.fromCharCode(byte)).join(
      "",
    ),
  );

const decodeFile = (body: string) =>
  Uint8Array.from(atob(body), (char) => char.charCodeAt(0)).buffer;
type SalesSummaryRow = {
  productId: string;
  year: string;
  monthlyJson: string;
  daysJson: string | null;
};
export class D1Deps implements Deps {
  private allStocksCache: Promise<Stock[]> | undefined;
  private salesSummaryCache = new Map<string, Promise<SalesSummaryRow[]>>();
  private fullSalesSummaryCache = new Map<string, Promise<SalesSummaryRow[]>>();
  constructor(
    private db: D1Database,
    readonly tenantId = "T-SAMPLE",
    private readonly demandForecastEnabled = false,
  ) { this.googleTrends = new D1GoogleTrendsRepository(db); }
  private async all<T>(sql: string, ...args: unknown[]) {
    return (await this.db.prepare(sql).bind(...args).all<T>()).results;
  }
  private async recordImportedSale(storeId: string, productId: string) {
    try {
      await this.db.prepare("INSERT OR IGNORE INTO sales_daily_imports(tenant_id,store_id,product_id) VALUES(?,?,?)").bind(this.tenantId, storeId, productId).run();
    } catch (error) {
      if (!String(error).includes("no such table: sales_daily_imports")) throw error;
    }
  }
  private recordDailyStock(storeId: string, productId: string, date: string, onHand: number) {
    return this.db.prepare("INSERT OR REPLACE INTO stock_daily(tenant_id,store_id,product_id,stock_date,on_hand) VALUES(?,?,?,?,?)").bind(this.tenantId, storeId, productId, date, onHand);
  }
  private async orderLines(id: string) {
    return this.all<OrderLine>(
      "SELECT product_id productId,quantity,unit_price unitPrice FROM order_lines WHERE order_id=? ORDER BY rowid",
      id,
    );
  }
  private async voucherLines(id: string) {
    return this.all<VoucherLine>(
      "SELECT name,quantity,unit_price unitPrice FROM voucher_lines WHERE voucher_id=? ORDER BY rowid",
      id,
    );
  }
  stores = {
    list: async () => {
      const stores = await this.all<Store>("SELECT id,name,(SELECT json_group_array(department) FROM (SELECT department FROM store_departments d WHERE d.store_id=stores.id AND d.tenant_id=? ORDER BY department)) departments FROM stores WHERE tenant_id=? ORDER BY stores.rowid", this.tenantId, this.tenantId);
      const [products, stocks, sales, alerts] = await Promise.all([
        this.products.listBase(),
        this.stock.list(),
        this.sales.listMonthlyTotals(),
        this.alerts.list(),
      ]);
      const productDepartment = new Map(
        products.map((product) => [
          product.id,
          `${Object.entries(departmentNames).find(([, name]) => name === product.department)?.[0] ?? product.department}\u0000${product.condition}`,
        ]),
      );
      const stockTotals = new Map<string, number>();
      const salesTotals = new Map<string, number>();
      const unhandledAlerts = new Map<string, number>();
      for (const stock of stocks) {
        const category = productDepartment.get(stock.productId);
        if (category)
          stockTotals.set(
            `${stock.storeId}\u0000${category}`,
            (stockTotals.get(`${stock.storeId}\u0000${category}`) ?? 0) +
              stock.onHand,
          );
      }
      for (const sale of sales) {
        const category = productDepartment.get(sale.productId);
        if (category)
          salesTotals.set(
            `${sale.storeId}\u0000${category}`,
            (salesTotals.get(`${sale.storeId}\u0000${category}`) ?? 0) +
              sale.quantity,
          );
      }
      for (const alert of alerts) {
        if (alert.status === "未対応")
          unhandledAlerts.set(
            alert.storeId,
            (unhandledAlerts.get(alert.storeId) ?? 0) + 1,
          );
      }
      return stores.map((store) => {
        const keys =
          typeof store.departments === "string"
            ? (JSON.parse(store.departments) as string[])
            : store.departments;
        const details = keys
          .map((key) => {
            const name = departmentNames[key] ?? key;
            const newCategory = `${key}\u0000new`;
            const usedCategory = `${key}\u0000used`;
            const newOnHand = stockTotals.get(`${store.id}\u0000${newCategory}`) ?? 0;
            const newSold = salesTotals.get(`${store.id}\u0000${newCategory}`) ?? 0;
            const usedOnHand = stockTotals.get(`${store.id}\u0000${usedCategory}`) ?? 0;
            const usedSold = salesTotals.get(`${store.id}\u0000${usedCategory}`) ?? 0;
            const newStockDays = newOnHand > 0 && newSold > 0 ? Math.round(newOnHand / (newSold / 365)) : null;
            const usedStockDays = usedOnHand > 0 && usedSold > 0 ? Math.round(usedOnHand / (usedSold / 365)) : null;
            return {
              key,
              name,
              newStockDays,
              usedStockDays,
            };
          })
          .filter(
            (detail, index, all) =>
              all.findIndex((candidate) => candidate.name === detail.name) ===
              index,
          );
        const values = details
          .flatMap(
            (d: {
              newStockDays: number | null;
              usedStockDays: number | null;
            }) => [d.newStockDays, d.usedStockDays],
          )
          .filter((v): v is number => v !== null)
          .sort((a, b) => a - b);
        const stockDaysMedian = values.length
          ? Math.round(
              values.length % 2
                ? values[Math.floor(values.length / 2)]
                : (values[values.length / 2 - 1] + values[values.length / 2]) /
                    2,
            )
          : null;
        return {
          ...store,
          departments: details.map((d) => d.name),
          departmentDetails: details,
          stockDaysMedian,
          unhandledAlertCount: unhandledAlerts.get(store.id) ?? 0,
        };
      });
    },
    listWithOrgUnit: async (): Promise<StoreWithOrgUnit[]> => {
      const stores = await this.stores.list();
      const orgUnits = await this.all<{ id: string; orgUnitId: string | null }>(
        "SELECT id,org_unit_id orgUnitId FROM stores WHERE tenant_id=? ORDER BY rowid",
        this.tenantId,
      );
      const orgUnitByStoreId = new Map(orgUnits.map((store) => [store.id, store.orgUnitId]));
      return stores.map((store) => ({
        ...store,
        orgUnitId: orgUnitByStoreId.get(store.id) ?? null,
      }));
    },
    codes: async () =>
      this.all<{ id: string; name: string; code: string | null }>(
        "SELECT id,name,code FROM stores WHERE tenant_id=?",
        this.tenantId,
      ),
    codesForImport: async () => this.stores.codes(),
    get: async (id: string) =>
      this.stores.list().then((x) => x.find((s) => s.id === id)),
    create: async (store: { id: string; name: string; code: string; orgUnitId?: string }) => {
      await this.db.prepare("INSERT INTO stores (id,name,code,tenant_id,org_unit_id) VALUES(?,?,?,?,?)").bind(store.id, store.name, store.code, this.tenantId, store.orgUnitId ?? null).run();
    },
    addDepartments: async (storeId: string, departments: Department[]) => {
      for (const department of departments) await this.db.prepare("INSERT OR IGNORE INTO store_departments(store_id,department,tenant_id) VALUES(?,?,?)").bind(storeId, department, this.tenantId).run();
    },
    setOrgUnit: async (storeId: string, orgUnitId: string) => {
      await this.db
        .prepare("UPDATE stores SET org_unit_id=? WHERE id=? AND tenant_id=?")
        .bind(orgUnitId, storeId, this.tenantId)
        .run();
    },
  };

  orderHistory = {
    list: async () =>
      this.all<OrderHistory>(
        "SELECT ol.product_id productId,o.supplier supplier,o.created_at orderedAt,(SELECT MIN(v.date) FROM vouchers v WHERE v.order_id=o.id AND v.tenant_id=o.tenant_id AND v.type='納品書') receivedOn FROM orders o JOIN order_lines ol ON ol.order_id=o.id WHERE o.tenant_id=?",
        this.tenantId,
      ),
  };
  products = {
    listBase: async () =>
      this.all<Product>(
        "SELECT id,name,code,jan,department,condition,price,lead_time_days leadTimeDays,safety_stock safetyStock,target_stock targetStock,net_trend_term netTrendTerm,trade_term tradeTerm,return_deadline returnDeadline,market_price marketPrice,market_source marketSource,market_date marketDate FROM products WHERE tenant_id=? ORDER BY rowid",
        this.tenantId,
      ),
    listForImport: async () => this.products.listBase(),
    list: async (storeId?: string, isStoreProductVisible?: IsStoreProductVisible) => {
      const base = await this.all<Product>(
        "SELECT id,name,code,jan,department,condition,price,lead_time_days leadTimeDays,safety_stock safetyStock,target_stock targetStock,net_trend_term netTrendTerm,trade_term tradeTerm,return_deadline returnDeadline,market_price marketPrice,market_source marketSource,market_date marketDate FROM products WHERE tenant_id=? ORDER BY rowid",
        this.tenantId,
      );
      const stocks = (await this.stock.list(storeId)).filter((x) =>
        inScope(x.storeId, x.productId, isStoreProductVisible),
      );
      const asOfDate = new Date().toISOString().slice(0, 10);
      const weeklyStart = new Date(Date.parse(`${asOfDate}T00:00:00Z`) - (this.demandForecastEnabled ? 84 : 83) * 86400000).toISOString().slice(0, 10);
      const forecastStart = this.demandForecastEnabled ? new Date(Date.parse(`${asOfDate}T00:00:00Z`) - 105 * 86400000).toISOString().slice(0, 10) : weeklyStart;
      const forecastEnd = this.demandForecastEnabled ? recentSalesWindowBounds(asOfDate).endDate : asOfDate;
      const summaryRows = await this.readSalesSummaryRows(undefined, forecastStart.slice(0, 4), asOfDate.slice(0, 4), true, forecastStart.slice(0, 7), asOfDate.slice(0, 7));
      const sales = this.monthlySalesFromRows(summaryRows, storeId).filter((x) =>
        inScope(x.storeId, x.productId, isStoreProductVisible),
      );
      const rows = storeId
        ? base.filter((product) =>
            stocks.some((stock) => stock.productId === product.id),
          )
        : base;
      const forecastSales = this.recentSalesFromRows(summaryRows, forecastStart, forecastEnd).filter((x) => (!storeId || x.storeId === storeId) && inScope(x.storeId, x.productId, isStoreProductVisible));
      const weeklySales = forecastSales.filter((sale) => sale.soldOn >= weeklyStart);
      const salesByProduct = groupBy(sales, (sale) => sale.productId);
      const stocksByProduct = groupBy(stocks, (stock) => stock.productId);
      const recentSalesByProduct = groupBy(weeklySales, (sale) => sale.productId);
      const forecastSalesByProduct = groupBy(forecastSales, (sale) => sale.productId);
      return rows.map((p) => {
        const productStocks = stocksByProduct.get(p.id) ?? [];
        return {
          ...p,
          stock: productStocks.reduce((sum, stock) => sum + stock.onHand, 0),
          ...productMetrics(
            p,
            productStocks,
            salesByProduct.get(p.id) ?? [],
            recentSalesByProduct.get(p.id) ?? [],
            asOfDate,
            null,
            asOfDate,
            this.demandForecastEnabled,
            forecastSalesByProduct.get(p.id) ?? [],
          ),
        };
      });
    },
    get: async (id: string, isStoreProductVisible?: IsStoreProductVisible) => {
      const rows = await this.all<Product>(
        "SELECT id,name,code,jan,department,condition,price,lead_time_days leadTimeDays,safety_stock safetyStock,target_stock targetStock,net_trend_term netTrendTerm,trade_term tradeTerm,return_deadline returnDeadline,market_price marketPrice,market_source marketSource,market_date marketDate FROM products WHERE id=? AND tenant_id=? ORDER BY rowid",
        id,
        this.tenantId,
      );
      if (!rows[0]) return undefined;
      const latestDate = new Date().toISOString().slice(0, 10);
      const weeklyStart = new Date(Date.parse(`${latestDate}T00:00:00Z`) - (this.demandForecastEnabled ? 84 : 83) * 86400000).toISOString().slice(0, 10);
      const forecastStart = this.demandForecastEnabled ? new Date(Date.parse(`${latestDate}T00:00:00Z`) - 105 * 86400000).toISOString().slice(0, 10) : weeklyStart;
      const forecastEnd = this.demandForecastEnabled ? recentSalesWindowBounds(latestDate).endDate : latestDate;
      const [history, stocks, summaryRows] = await Promise.all([
        this.all<{ price: number; changedAt: string }>(
          "SELECT price,changed_at changedAt FROM product_price_history WHERE product_id=? ORDER BY changed_at",
          id,
        ),
        this.stock.list(undefined, id),
        this.readSalesSummaryRows(id, forecastStart.slice(0, 4), latestDate.slice(0, 4), true, forecastStart.slice(0, 7), latestDate.slice(0, 7)),
      ]);
      const sales = this.monthlySalesFromRows(summaryRows, undefined, id);
      const forecastSales = this.recentSalesFromRows(summaryRows, forecastStart, forecastEnd).filter((x) => inScope(x.storeId, x.productId, isStoreProductVisible));
      const weeklySales = forecastSales.filter((sale) => sale.soldOn >= weeklyStart);
      const scopedStocks = stocks.filter((x) =>
        inScope(x.storeId, x.productId, isStoreProductVisible),
      );
      const scopedSales = sales.filter((x) =>
        inScope(x.storeId, x.productId, isStoreProductVisible),
      );
      return {
        ...rows[0],
        history,
        stock: stockForProduct(id, scopedStocks),
        ...productMetrics(rows[0], scopedStocks, scopedSales, weeklySales, latestDate, null, latestDate, this.demandForecastEnabled, forecastSales),
      };
    },
    updatePrice: async (id: string, price: number) => {
      const old = await this.products.get(id);
      await this.db
        .prepare("UPDATE products SET price=? WHERE id=? AND tenant_id=?")
        .bind(price, id, this.tenantId)
        .run();
      await this.db
        .prepare("INSERT INTO product_price_history VALUES(?,?,?)")
        .bind(id, price, new Date().toISOString())
        .run();
      return old ? { ...old, price } : undefined;
    },
    fillMissingPrice: async (id: string, price: number) => {
      const old = await this.products.get(id);
      if (!old || old.price !== 0) return old;
      return this.products.updatePrice(id, price);
    },

    create: async (product: Product) => {
      await this.db.prepare("INSERT INTO products (id,name,code,jan,department,condition,price,lead_time_days,safety_stock,target_stock,tenant_id) VALUES(?,?,?,?,?,?,?,?,?,?,?)").bind(product.id, product.name, product.code, product.jan, product.department, product.condition, product.price, product.leadTimeDays, product.safetyStock, product.targetStock, this.tenantId).run();
    },
    updateDepartment: async (id: string, department: string) => {
      await this.db.prepare("UPDATE products SET department=? WHERE id=? AND tenant_id=?").bind(department, id, this.tenantId).run();
    },
    updateNetTrendTerm: async (id: string, term: string | null) => { await this.db.prepare("UPDATE products SET net_trend_term=? WHERE id=? AND tenant_id=?").bind(term, id, this.tenantId).run(); return this.products.get(id); },
    getNetTrendProduct: async (id: string) => (await this.all<Product>("SELECT id,name,code,jan,department,condition,price,lead_time_days leadTimeDays,safety_stock safetyStock,target_stock targetStock,net_trend_term netTrendTerm,trade_term tradeTerm,return_deadline returnDeadline,market_price marketPrice,market_source marketSource,market_date marketDate FROM products WHERE id=? AND tenant_id=? LIMIT 1", id, this.tenantId))[0],

  };
  stockHistory = {
    listSince: async (date: string) => {
      try { return await this.all<StockDay>("SELECT store_id storeId,product_id productId,stock_date date,on_hand onHand FROM stock_daily WHERE tenant_id=? AND stock_date>=? ORDER BY stock_date", this.tenantId, date); }
      catch (error) { if (String(error).includes("no such table: stock_daily")) return []; throw error; }
    },
    listStockoutDays: async () => {
      try { return await this.all<StockoutDay>("SELECT d.store_id storeId,d.product_id productId,d.stock_date date FROM stock_daily d WHERE d.tenant_id=? AND d.on_hand<=0 AND (EXISTS (SELECT 1 FROM sales_daily_imports i WHERE i.tenant_id=d.tenant_id AND i.store_id=d.store_id AND i.product_id=d.product_id) OR EXISTS (SELECT 1 FROM sales_daily daily WHERE daily.tenant_id=d.tenant_id AND daily.store_id=d.store_id AND daily.product_id=d.product_id AND strftime('%d',daily.sold_on)<>'01')) AND NOT EXISTS (SELECT 1 FROM sales_daily s WHERE s.tenant_id=d.tenant_id AND s.store_id=d.store_id AND s.product_id=d.product_id AND s.sold_on=d.stock_date AND s.quantity>0) ORDER BY d.stock_date", this.tenantId); }
      catch (error) { if (String(error).includes("no such table: stock_daily")) return []; throw error; }
    },
  };
  stockCounts = {
    list: async (storeId?: string) => { try { return await this.all<StockCount>(`SELECT store_id storeId,product_id productId,counted_on countedOn,book_quantity bookQuantity,counted_quantity countedQuantity,difference FROM stock_counts WHERE tenant_id=?${storeId ? " AND store_id=?" : ""} ORDER BY counted_on DESC`, this.tenantId, ...[storeId].filter((value): value is string => Boolean(value))); } catch (error) { if (String(error).includes("no such table: stock_counts")) return []; throw error; } },
    apply: async (input: { storeId: string; productId: string; countedOn: string; countedQuantity: number }) => {
      const current = await this.db.prepare("SELECT on_hand onHand,in_transit inTransit,on_order onOrder,as_of asOf FROM stock_snapshots WHERE tenant_id=? AND store_id=? AND product_id=?").bind(this.tenantId, input.storeId, input.productId).first<Stock>();
      const prior = await this.db.prepare("SELECT book_quantity bookQuantity FROM stock_counts WHERE tenant_id=? AND store_id=? AND product_id=? AND counted_on=?").bind(this.tenantId, input.storeId, input.productId, input.countedOn).first<{ bookQuantity: number }>();
      const bookQuantity = prior?.bookQuantity ?? current?.onHand ?? 0;
      await this.db.batch([
        this.db.prepare("INSERT OR REPLACE INTO stock_counts(tenant_id,store_id,product_id,counted_on,book_quantity,counted_quantity,difference,recorded_at) VALUES(?,?,?,?,?,?,?,?)").bind(this.tenantId,input.storeId,input.productId,input.countedOn,bookQuantity,input.countedQuantity,input.countedQuantity-bookQuantity,new Date().toISOString()),
        this.db.prepare("INSERT INTO stock_movements(tenant_id,store_id,product_id,occurred_on,kind,on_hand_delta,in_transit_delta,on_order_delta) VALUES(?,?,?,?,?,?,?,?)").bind(this.tenantId,input.storeId,input.productId,input.countedOn,"adjustment",input.countedQuantity-(current?.onHand ?? 0),0,0),
        this.db.prepare("INSERT OR REPLACE INTO stock_snapshots(store_id,product_id,on_hand,in_transit,on_order,as_of,tenant_id) VALUES(?,?,?,?,?,?,?)").bind(input.storeId,input.productId,input.countedQuantity,current?.inTransit ?? 0,current?.onOrder ?? 0,current && current.asOf > input.countedOn ? current.asOf : input.countedOn,this.tenantId),
        this.db.prepare("INSERT OR REPLACE INTO stock_daily(tenant_id,store_id,product_id,stock_date,on_hand) VALUES(?,?,?,?,?)").bind(this.tenantId,input.storeId,input.productId,input.countedOn,input.countedQuantity),
      ]);
      this.allStocksCache = undefined;
    },
  };
  googleTrends: GoogleTrendsRepository;
  netTrend: NetTrendRepository = {
    listWeekly: async (productId, term, weekStarts) => weekStarts.length ? this.all<{ weekStart: string; views: number; fetchedAt: string }>(`SELECT week_start weekStart,views,fetched_at fetchedAt FROM net_trend_weekly WHERE product_id=? AND term=? AND week_start IN (${weekStarts.map(() => "?").join(",")}) ORDER BY week_start LIMIT 12`, productId, term, ...weekStarts) : [],
    saveWeekly: async (productId, term, weeks, fetchedAt) => { if (weeks.length) await this.db.batch(weeks.map((week) => this.db.prepare("INSERT OR REPLACE INTO net_trend_weekly(product_id,term,week_start,views,fetched_at) VALUES(?,?,?,?,?)").bind(productId, term, week.weekStart, week.views, fetchedAt))); },
    getArticleCheck: async (productId, term) => { void productId; void term; return null; },
    saveArticleCheck: async () => {},
    listBlueskyWeekly: async (productId, term, weekStarts) => weekStarts.length ? this.all<{ weekStart: string; count: number; capped: number; fetchedAt: string }>(`SELECT week_start weekStart,post_count count,capped,fetched_at fetchedAt FROM net_trend_bluesky_weekly WHERE product_id=? AND term=? AND week_start IN (${weekStarts.map(() => "?").join(",")}) ORDER BY week_start LIMIT 12`, productId, term, ...weekStarts).then((rows) => rows.map((row) => ({ ...row, capped: Boolean(row.capped) }))) : [],
    saveBlueskyWeekly: async () => {},
  };
  pageviews = new WikimediaPageviews(fetch);
  bluesky = new BlueskyPosts(fetch);
  stock = {
    list: async (storeId?: string, productId?: string) => {
      const rows =
        !storeId && !productId
          ? (this.allStocksCache ??= this.all<Stock>(
              `SELECT store_id storeId,product_id productId,on_hand onHand,in_transit inTransit,on_order onOrder,as_of asOf FROM stock_snapshots WHERE tenant_id=?${storeId ? " AND store_id=?" : ""}${productId ? " AND product_id=?" : ""} ORDER BY rowid`,
              this.tenantId,
              ...[storeId, productId].filter((value): value is string =>
                Boolean(value),
              ),
            ))
          : await this.all<Stock>(
              `SELECT store_id storeId,product_id productId,on_hand onHand,in_transit inTransit,on_order onOrder,as_of asOf FROM stock_snapshots WHERE tenant_id=?${storeId ? " AND store_id=?" : ""}${productId ? " AND product_id=?" : ""} ORDER BY rowid`,
              this.tenantId,
              ...[storeId, productId].filter((value): value is string =>
                Boolean(value),
              ),
            );
      return rows;
    },
    upsert: async (v: Stock) => {
      const statements = [
        this.db.prepare("INSERT INTO stock_movements(tenant_id,store_id,product_id,occurred_on,kind,on_hand_delta,in_transit_delta,on_order_delta) SELECT ?,?,?,?,'adjustment',? - COALESCE((SELECT on_hand FROM stock_snapshots WHERE store_id=? AND product_id=? AND tenant_id=?),0),? - COALESCE((SELECT in_transit FROM stock_snapshots WHERE store_id=? AND product_id=? AND tenant_id=?),0),? - COALESCE((SELECT on_order FROM stock_snapshots WHERE store_id=? AND product_id=? AND tenant_id=?),0) WHERE NOT EXISTS (SELECT 1 FROM stock_snapshots WHERE store_id=? AND product_id=? AND tenant_id=?) OR ? - COALESCE((SELECT on_hand FROM stock_snapshots WHERE store_id=? AND product_id=? AND tenant_id=?),0) <> 0 OR ? - COALESCE((SELECT in_transit FROM stock_snapshots WHERE store_id=? AND product_id=? AND tenant_id=?),0) <> 0 OR ? - COALESCE((SELECT on_order FROM stock_snapshots WHERE store_id=? AND product_id=? AND tenant_id=?),0) <> 0").bind(this.tenantId, v.storeId, v.productId, v.asOf, v.onHand, v.storeId, v.productId, this.tenantId, v.inTransit, v.storeId, v.productId, this.tenantId, v.onOrder, v.storeId, v.productId, this.tenantId, v.storeId, v.productId, this.tenantId, v.onHand, v.storeId, v.productId, this.tenantId, v.inTransit, v.storeId, v.productId, this.tenantId, v.onOrder, v.storeId, v.productId, this.tenantId),
        this.db.prepare("INSERT OR REPLACE INTO stock_snapshots (store_id,product_id,on_hand,in_transit,on_order,as_of,tenant_id) VALUES(?,?,?,?,?,?,?)").bind(v.storeId, v.productId, v.onHand, v.inTransit, v.onOrder, v.asOf, this.tenantId),
        this.db.prepare("INSERT OR REPLACE INTO stock_import_lines(tenant_id,store_id,product_id,as_of,on_hand,in_transit,on_order,backfilled) VALUES(?,?,?,?,?,?,?,?)").bind(this.tenantId, v.storeId, v.productId, v.asOf, v.onHand, v.inTransit, v.onOrder, 0),
        this.db.prepare("INSERT OR REPLACE INTO stock_daily(tenant_id,store_id,product_id,stock_date,on_hand) VALUES(?,?,?,?,?)").bind(this.tenantId, v.storeId, v.productId, v.asOf, v.onHand),
      ];
      try {
        await this.db.batch(statements);
      } catch (error) {
        if (!String(error).includes("no such table: stock_daily")) throw error;
        await this.db.batch(statements.slice(0, 3));
      }
      this.allStocksCache = undefined;
      this.salesSummaryCache.clear();
      this.fullSalesSummaryCache.clear();
    },
  };
  stockImportLines = {
    find: async (storeId: string, productId: string, asOf: string) => { const row = await this.db.prepare("SELECT store_id storeId,product_id productId,as_of asOf,on_hand onHand,in_transit inTransit,on_order onOrder,backfilled FROM stock_import_lines WHERE tenant_id=? AND store_id=? AND product_id=? AND as_of=? LIMIT 1").bind(this.tenantId, storeId, productId, asOf).first<Omit<StockImportLine, "backfilled"> & { backfilled: number }>(); return row ? { ...row, backfilled: Boolean(row.backfilled) } : null; },
    record: async (line: StockImportLine) => { await this.db.prepare("INSERT OR REPLACE INTO stock_import_lines(tenant_id,store_id,product_id,as_of,on_hand,in_transit,on_order,backfilled) VALUES(?,?,?,?,?,?,?,?)").bind(this.tenantId, line.storeId, line.productId, line.asOf, line.onHand, line.inTransit, line.onOrder, line.backfilled ? 1 : 0).run(); },
  };
  stockMovements = {
    list: async (storeId?: string, productId?: string, asOf?: string) => this.all<StockMovement>(`SELECT store_id storeId,product_id productId,occurred_on occurredOn,kind,on_hand_delta onHandDelta,in_transit_delta inTransitDelta,on_order_delta onOrderDelta FROM stock_movements WHERE tenant_id=?${storeId ? " AND store_id=?" : ""}${productId ? " AND product_id=?" : ""}${asOf ? " AND occurred_on<=?" : ""} ORDER BY rowid`, this.tenantId, ...[storeId, productId, asOf].filter((value): value is string => Boolean(value))),
    append: async (movement: StockMovement) => { await this.db.prepare("INSERT INTO stock_movements(tenant_id,store_id,product_id,occurred_on,kind,on_hand_delta,in_transit_delta,on_order_delta) VALUES(?,?,?,?,?,?,?,?)").bind(this.tenantId, movement.storeId, movement.productId, movement.occurredOn, movement.kind, movement.onHandDelta, movement.inTransitDelta, movement.onOrderDelta).run(); },
  };
  salesAmounts = {
    listMonthly: async (storeId?: string, productId?: string) => {
      const filters = ["m.tenant_id=?"];
      const args: unknown[] = [this.tenantId];
      if (storeId) { filters.push("m.store_id=?"); args.push(storeId); }
      if (productId) { filters.push("m.product_id=?"); args.push(productId); }
      return this.all<SalesAmountRow>(
        `SELECT m.store_id storeId,m.product_id productId,m.period,m.amount,m.unit,s.source source FROM sales_monthly_amount m LEFT JOIN product_sources s ON s.tenant_id=m.tenant_id AND s.product_id=m.product_id WHERE ${filters.join(" AND ")} ORDER BY m.product_id,m.period`,
        ...args,
      );
    },
  };
  private salesYearStatements(productId: string, soldOn: string) {
    const year = soldOn.slice(0, 4);
    const statements = [
      this.db.prepare("DELETE FROM sales_product_year WHERE product_id=? AND tenant_id=? AND year=?").bind(productId, this.tenantId, year),
      this.db.prepare("INSERT INTO sales_product_year SELECT product_id,substr(sold_on,1,4),tenant_id,SUM(quantity),json_group_array(json_object('storeId',store_id,'productId',product_id,'soldOn',sold_on,'quantity',quantity,'amount',amount) ORDER BY rowid) FROM sales_daily_weekday WHERE product_id=? AND tenant_id=? AND substr(sold_on,1,4)=? GROUP BY product_id,substr(sold_on,1,4),tenant_id").bind(productId, this.tenantId, year),
      this.db.prepare("DELETE FROM sales_product_year_summary WHERE product_id=? AND tenant_id=? AND year=?").bind(productId, this.tenantId, year),
      this.db.prepare("WITH daily AS (SELECT sales_product_year.product_id,sales_product_year.year,sales_product_year.tenant_id,json_extract(sales_json.value,'$.storeId') AS store_id,json_extract(sales_json.value,'$.soldOn') AS sold_on,json_extract(sales_json.value,'$.quantity') AS quantity,json_extract(sales_json.value,'$.amount') AS amount,sales_json.key AS row_order FROM sales_product_year,json_each(sales_product_year.daily_json) AS sales_json WHERE sales_product_year.product_id=? AND sales_product_year.tenant_id=? AND sales_product_year.year=?), store_month AS (SELECT product_id,year,tenant_id,store_id,substr(sold_on,1,7) AS month,SUM(quantity) AS total,group_concat(substr(sold_on,9,2) || ':' || quantity || CASE WHEN amount IS NULL THEN '' ELSE ':' || amount END ORDER BY row_order) AS days,MIN(row_order) AS first_order FROM daily GROUP BY product_id,year,tenant_id,store_id,substr(sold_on,1,7)), ordered_store_month AS (SELECT * FROM store_month ORDER BY first_order) INSERT INTO sales_product_year_summary(product_id,year,tenant_id,monthly_json,days_json) SELECT product_id,year,tenant_id,json_group_array(json_array(store_id,month,total)),json_group_array(json_array(store_id,month,days)) FROM ordered_store_month GROUP BY product_id,year,tenant_id").bind(productId, this.tenantId, year),
    ];
    const monthStatements = [
      this.db.prepare("DELETE FROM sales_product_month_days WHERE product_id=? AND tenant_id=? AND substr(month,1,4)=?").bind(productId, this.tenantId, year),
      this.db.prepare("INSERT INTO sales_product_month_days (tenant_id,month,product_id,days_json) SELECT tenant_id,json_extract(day.value,'$[1]'),product_id,json_group_array(json(day.value) ORDER BY day.key) FROM sales_product_year_summary,json_each(sales_product_year_summary.days_json) AS day WHERE product_id=? AND tenant_id=? AND year=? GROUP BY tenant_id,json_extract(day.value,'$[1]'),product_id").bind(productId, this.tenantId, year),
    ];
    const weeklyStatements = [
      this.db.prepare("DELETE FROM sales_product_year_weeks WHERE product_id=? AND tenant_id=? AND year=?").bind(productId, this.tenantId, year),
      this.db.prepare("WITH daily AS (SELECT json_extract(sales_json.value,'$.storeId') store_id,json_extract(sales_json.value,'$.soldOn') sold_on,json_extract(sales_json.value,'$.quantity') quantity,json_extract(sales_json.value,'$.amount') amount FROM sales_product_year,json_each(sales_product_year.daily_json) sales_json WHERE product_id=? AND tenant_id=? AND year=?), grouped AS (SELECT store_id,sold_on,date(sold_on,'-'||((CAST(strftime('%w',sold_on) AS INTEGER)+6)%7)||' days') week_start,CAST(strftime('%w',sold_on) AS INTEGER) day_of_week,quantity,amount FROM daily), weekly AS (SELECT store_id,week_start,CAST((julianday(week_start)-julianday(date(?||'-01-01','-'||((CAST(strftime('%w',?||'-01-01') AS INTEGER)+6)%7)||' days')))/7 AS INTEGER) week_offset,SUM(quantity) quantity_total,(CAST(strftime('%w',MIN(sold_on)) AS INTEGER)+6)%7 first_day_index,SUM(CASE WHEN substr(sold_on,1,7)>substr(week_start,1,7) THEN quantity ELSE 0 END) next_month_quantity,(CAST(strftime('%w',MIN(CASE WHEN substr(sold_on,1,7)>substr(week_start,1,7) THEN sold_on END)) AS INTEGER)+6)%7 next_month_first_day_index,json_array(MAX(CASE WHEN day_of_week=1 THEN quantity END),MAX(CASE WHEN day_of_week=2 THEN quantity END),MAX(CASE WHEN day_of_week=3 THEN quantity END),MAX(CASE WHEN day_of_week=4 THEN quantity END),MAX(CASE WHEN day_of_week=5 THEN quantity END),MAX(CASE WHEN day_of_week=6 THEN quantity END),MAX(CASE WHEN day_of_week=0 THEN quantity END)) quantities,json_array(MAX(CASE WHEN day_of_week=1 THEN amount END),MAX(CASE WHEN day_of_week=2 THEN amount END),MAX(CASE WHEN day_of_week=3 THEN amount END),MAX(CASE WHEN day_of_week=4 THEN amount END),MAX(CASE WHEN day_of_week=5 THEN amount END),MAX(CASE WHEN day_of_week=6 THEN amount END),MAX(CASE WHEN day_of_week=0 THEN amount END)) amounts FROM grouped GROUP BY store_id,week_start), store_weeks AS (SELECT store_id,json_group_array(json(CASE WHEN amounts='[null,null,null,null,null,null,null]' THEN json_array(week_offset,json(quantities),json_array(quantity_total,first_day_index,next_month_quantity,next_month_first_day_index)) ELSE json_array(week_offset,json(quantities),json(amounts),json_array(quantity_total,first_day_index,next_month_quantity,next_month_first_day_index)) END) ORDER BY week_start) weeks_json,     json_group_array(json(CASE WHEN amounts='[null,null,null,null,null,null,null]' THEN CASE WHEN next_month_quantity=0 AND next_month_first_day_index IS NULL THEN CASE WHEN first_day_index=0 THEN json_array(week_offset,CASE WHEN quantity_total=CAST(quantity_total AS INTEGER) THEN CAST(quantity_total AS INTEGER) ELSE quantity_total END) ELSE json_array(week_offset,CASE WHEN quantity_total=CAST(quantity_total AS INTEGER) THEN CAST(quantity_total AS INTEGER) ELSE quantity_total END,first_day_index) END ELSE json_array(week_offset,CASE WHEN quantity_total=CAST(quantity_total AS INTEGER) THEN CAST(quantity_total AS INTEGER) ELSE quantity_total END,first_day_index,next_month_quantity,next_month_first_day_index) END ELSE json_array(week_offset,json(quantities),json(amounts),json_array(quantity_total,first_day_index,next_month_quantity,next_month_first_day_index)) END) ORDER BY week_start) summaries_json,     json_group_object(week_offset,json(CASE WHEN amounts='[null,null,null,null,null,null,null]' THEN json_array(week_offset,json(quantities),json_array(quantity_total,first_day_index,next_month_quantity,next_month_first_day_index)) ELSE json_array(week_offset,json(quantities),json(amounts),json_array(quantity_total,first_day_index,next_month_quantity,next_month_first_day_index)) END) ORDER BY week_start) boundaries_json FROM weekly GROUP BY store_id) INSERT INTO sales_product_year_weeks(tenant_id,product_id,year,source_quantity_total,source_daily_json_length,weeks_json,window_weeks_json) SELECT ?,?,?,source.quantity_total,LENGTH(source.daily_json),json_group_array(json_array(store_weeks.store_id,json(store_weeks.weeks_json)) ORDER BY store_weeks.store_id),json_group_array(json_array(store_weeks.store_id,json(store_weeks.summaries_json),json(store_weeks.boundaries_json)) ORDER BY store_weeks.store_id) FROM store_weeks JOIN sales_product_year source ON source.tenant_id=? AND source.product_id=? AND source.year=? GROUP BY source.tenant_id,source.product_id,source.year").bind(productId, this.tenantId, year, year, year, this.tenantId, productId, year, this.tenantId, productId, year),
    ];
    return [...statements, ...monthStatements, ...weeklyStatements];
  }
  private readSalesSummaryRows(productId: string | undefined, startYear?: string, endYear?: string, includeDays = false, startMonth?: string, endMonth?: string) {
    const key = productId ?? "";
    if (includeDays) {
      const cached = this.fullSalesSummaryCache.get(key);
      if (cached) return cached;
    } else {
      const cachedFull = this.fullSalesSummaryCache.get(key);
      if (cachedFull) return cachedFull;
    }
    const cacheKey = `${key}\u0000${startYear ?? ""}\u0000${endYear ?? ""}\u0000${startMonth ?? ""}\u0000${endMonth ?? ""}\u0000${includeDays ? "days" : "monthly"}`;
    const cached = this.salesSummaryCache.get(cacheKey);
    if (cached) return cached;
    const daysSelection = includeDays && startYear && endYear && startMonth && endMonth
      ? "CASE WHEN year BETWEEN ? AND ? THEN (SELECT json_group_array(day.value) FROM json_each(sales_product_year_summary.days_json) AS day WHERE json_extract(day.value,'$[1]') BETWEEN ? AND ?) END daysJson"
      : includeDays && startYear && endYear
        ? "CASE WHEN year BETWEEN ? AND ? THEN days_json END daysJson"
        : includeDays ? "days_json daysJson" : "NULL daysJson";
    const rows = this.all<SalesSummaryRow>(
      `SELECT product_id productId,year,monthly_json monthlyJson,${daysSelection} FROM sales_product_year_summary WHERE tenant_id=?${productId ? " AND product_id=?" : ""} ORDER BY product_id,year`,
      ...(includeDays && startYear && endYear
        ? startMonth && endMonth
          ? [startYear, endYear, startMonth, endMonth]
          : [startYear, endYear]
        : []),
      this.tenantId,
      ...(productId ? [productId] : []),
    );
    this.salesSummaryCache.set(cacheKey, rows);
    if (includeDays) {
      const monthlyKey = `${key}\u0000\u0000\u0000\u0000\u0000monthly`;
      if (!this.salesSummaryCache.has(monthlyKey)) this.salesSummaryCache.set(monthlyKey, rows);
    }
    if (includeDays && !startYear && !endYear && !startMonth && !endMonth) this.fullSalesSummaryCache.set(key, rows);
    return rows;
  }
  private parseDailySales(rows: SalesSummaryRow[], recentStart?: string, recentEnd?: string): Sale[] {
    return rows.flatMap((row) => row.daysJson ? (JSON.parse(row.daysJson) as [string, string, string][]).flatMap(([storeId, month, days]) =>
      days.split(",").map((entry) => {
        const [day, quantityText, amountText] = entry.split(":");
        return { storeId, productId: row.productId, soldOn: `${month}-${day}`, quantity: Number(quantityText), amount: amountText === undefined ? null : Number(amountText) };
      }).filter((sale) => (!recentStart || sale.soldOn >= recentStart) && (!recentEnd || sale.soldOn <= recentEnd)),
    ) : []);
  }
  private monthlySalesFromRows(rows: SalesSummaryRow[], storeId?: string, productId?: string): MonthlySale[] {
    return rows.flatMap((row) => (JSON.parse(row.monthlyJson) as [string, string, number][]).map(([rowStoreId, month, quantity]) => ({ storeId: rowStoreId, productId: row.productId, soldOn: `${month}-01`, quantity }))).filter((sale) => (!storeId || sale.storeId === storeId) && (!productId || sale.productId === productId));
  }
  private recentSalesFromRows(rows: SalesSummaryRow[], start: string, end: string): Sale[] {
    return this.parseDailySales(rows.filter((row) => row.daysJson !== null), start, end);
  }
  private async readRecentSales(productId: string | undefined, asOfDate: string): Promise<Sale[]> {
    const start = new Date(Date.parse(`${asOfDate}T00:00:00Z`) - 83 * 86400000).toISOString().slice(0, 10);
    return this.recentSalesFromRows(await this.readSalesSummaryRows(productId, start.slice(0, 4), asOfDate.slice(0, 4), true, start.slice(0, 7), asOfDate.slice(0, 7)), start, asOfDate);
  }
  sales = {
    list: async (storeId?: string, productId?: string) => {
      const summaryRows = await this.readSalesSummaryRows(productId, undefined, undefined, true);
      let sales = summaryRows.length ? this.parseDailySales(summaryRows) : await this.all<Sale>(`SELECT store_id storeId,product_id productId,sold_on soldOn,quantity,amount FROM sales_daily WHERE tenant_id=?${storeId ? " AND store_id=?" : ""}${productId ? " AND product_id=?" : ""}`, this.tenantId, ...[storeId, productId].filter((value): value is string => Boolean(value)));
      if (!sales.length) sales = await this.all<Sale>(`SELECT store_id storeId,product_id productId,sold_on soldOn,quantity,amount FROM sales_daily_weekday WHERE tenant_id=?${storeId ? " AND store_id=?" : ""}${productId ? " AND product_id=?" : ""}`, this.tenantId, ...[storeId, productId].filter((value): value is string => Boolean(value)));
      return sales.filter((sale) => !storeId || sale.storeId === storeId);
    },
    listMonthlyTotals: async (storeId?: string, productId?: string) => {
      const summaryRows = await this.readSalesSummaryRows(productId);
      if (summaryRows.length) return this.monthlySalesFromRows(summaryRows, storeId, productId);
      const daily = await this.all<Sale>(`SELECT store_id storeId,product_id productId,sold_on soldOn,quantity,amount FROM sales_daily WHERE tenant_id=?${storeId ? " AND store_id=?" : ""}${productId ? " AND product_id=?" : ""}`, this.tenantId, ...[storeId, productId].filter((value): value is string => Boolean(value)));
      const source = daily.length ? daily : await this.all<Sale>(`SELECT store_id storeId,product_id productId,sold_on soldOn,quantity,amount FROM sales_daily_weekday WHERE tenant_id=?${storeId ? " AND store_id=?" : ""}${productId ? " AND product_id=?" : ""}`, this.tenantId, ...[storeId, productId].filter((value): value is string => Boolean(value)));
      const totals = new Map<string, MonthlySale>();
      for (const sale of source) {
        const soldOn = `${sale.soldOn.slice(0, 7)}-01`;
        const key = `${sale.storeId}\u0000${sale.productId}\u0000${soldOn}`;
        const current = totals.get(key);
        if (current) current.quantity += sale.quantity;
        else totals.set(key, { storeId: sale.storeId, productId: sale.productId, soldOn, quantity: sale.quantity });
      }
      return [...totals.values()];
    },
    listDemandSales: async (asOf: string): Promise<DemandRow[]> => {
      const windowStart = new Date(Date.parse(`${asOf}T00:00:00Z`) - 364 * 86400000).toISOString().slice(0, 10);
      const windowEnd = asOf;
      const { startDate: recentStart, previousStartDate: previousStart } = recentSalesWindowBounds(asOf);
      const weeklyAggregateRows = await this.all<{
        productId: string;
        year: string;
        weeksJson: string;
      }>(`WITH bounds AS (SELECT ? window_start,? as_of,? recent_start,? previous_start),
        sources AS MATERIALIZED (
          SELECT product_id,year,CASE WHEN window_weeks_json IS NULL THEN weeks_json END weeks_json,window_weeks_json,
            CAST(julianday(window_start)-julianday(date(year||'-01-01','-'||((CAST(strftime('%w',year||'-01-01') AS INTEGER)+6)%7)||' days')) AS INTEGER) window_start_day,
            CAST(julianday(as_of)-julianday(date(year||'-01-01','-'||((CAST(strftime('%w',year||'-01-01') AS INTEGER)+6)%7)||' days')) AS INTEGER) as_of_day,
            CAST(julianday(recent_start)-julianday(date(year||'-01-01','-'||((CAST(strftime('%w',year||'-01-01') AS INTEGER)+6)%7)||' days')) AS INTEGER) recent_start_day,
            CAST(julianday(previous_start)-julianday(date(year||'-01-01','-'||((CAST(strftime('%w',year||'-01-01') AS INTEGER)+6)%7)||' days')) AS INTEGER) previous_start_day
          FROM sales_product_year_weeks,bounds WHERE tenant_id=? AND year BETWEEN ? AND ?
        )
        SELECT product_id productId,year,CASE WHEN window_weeks_json IS NULL THEN weeks_json ELSE (
          SELECT json_group_array(json(json_extract(store.value,'$[0]','$[1]',
            '$[2]."'||CAST((window_start_day-CASE WHEN window_start_day<0 THEN 6 ELSE 0 END)/7 AS INTEGER)||'"',
            '$[2]."'||CAST((as_of_day-CASE WHEN as_of_day<0 THEN 6 ELSE 0 END)/7 AS INTEGER)||'"',
            '$[2]."'||CAST((recent_start_day-CASE WHEN recent_start_day<0 THEN 6 ELSE 0 END)/7 AS INTEGER)||'"',
            '$[2]."'||CAST((previous_start_day-CASE WHEN previous_start_day<0 THEN 6 ELSE 0 END)/7 AS INTEGER)||'"'
          )) ORDER BY CAST(store.key AS INTEGER)) FROM json_each(sources.window_weeks_json) store
        ) END weeksJson FROM sources ORDER BY product_id,year`, windowStart, windowEnd, recentStart, previousStart, this.tenantId, windowStart.slice(0, 4), windowEnd.slice(0, 4));
      return demandRowsOfWeeklySales(weeklyAggregateRows.map((row) => ({
        productId: row.productId,
        year: row.year,
        weeksJson: row.weeksJson,
      })), asOf);
    },
    upsert: async (v: Sale) => {
      const previous = await this.db
        .prepare(
          "SELECT quantity FROM sales_daily_weekday WHERE store_id=? AND product_id=? AND sold_on=? AND tenant_id=?",
        )
        .bind(v.storeId, v.productId, v.soldOn, this.tenantId)
        .first<{ quantity: number }>();
      const existingDaily = previous ?? await this.db
        .prepare("SELECT quantity FROM sales_daily WHERE store_id=? AND product_id=? AND sold_on=? AND tenant_id=?")
        .bind(v.storeId, v.productId, v.soldOn, this.tenantId)
        .first<{ quantity: number }>();
      const delta = v.quantity - (existingDaily?.quantity ?? 0);
      await this.db.batch([
        this.db
          .prepare(
            "INSERT INTO sales_daily (store_id,product_id,sold_on,quantity,amount,tenant_id) VALUES(?,?,?,?,?,?) ON CONFLICT(store_id,product_id,sold_on) DO UPDATE SET quantity=sales_daily.quantity+excluded.quantity, amount=excluded.amount",
          )
          .bind(v.storeId, v.productId, v.soldOn, delta, v.amount ?? null, this.tenantId),
        this.db
          .prepare(
            "INSERT INTO sales_daily_weekday (store_id,product_id,sold_on,quantity,amount,tenant_id) VALUES(?,?,?,?,?,?) ON CONFLICT(store_id,product_id,sold_on) DO UPDATE SET quantity=excluded.quantity, amount=excluded.amount",
          )
          .bind(v.storeId, v.productId, v.soldOn, v.quantity, v.amount ?? null, this.tenantId),
        ...(await this.salesYearStatements(v.productId, v.soldOn)),
      ]);
      await this.recordImportedSale(v.storeId, v.productId);
      this.salesSummaryCache.clear();
      this.fullSalesSummaryCache.clear();
    },
  };
  alerts = {
    list: async (storeId?: string) =>
      this.all<Alert>(
        `SELECT id,kind,product_id productId,store_id storeId,status,created_at createdAt FROM alerts WHERE tenant_id=?${storeId ? " AND store_id=?" : ""} ORDER BY rowid`,
        this.tenantId,
        ...[storeId].filter((value): value is string => Boolean(value)),
      ),
    get: async (id: string) =>
      this.all<Alert>(
        "SELECT id,kind,product_id productId,store_id storeId,status,created_at createdAt FROM alerts WHERE id=? AND tenant_id=?",
        id,
        this.tenantId,
      ).then((x) => x[0]),
    save: async (v: Alert) => {
      await this.db
        .prepare(
          "INSERT INTO alerts (id,kind,product_id,store_id,status,created_at,tenant_id) VALUES(?,?,?,?,?,?,?)",
        )
        .bind(
          v.id,
          v.kind,
          v.productId,
          v.storeId,
          v.status,
          v.createdAt,
          this.tenantId,
        )
        .run();
    },
    updateStatus: async (id: string, status: Alert["status"]) => {
      await this.db
        .prepare("UPDATE alerts SET status=? WHERE id=? AND tenant_id=?")
        .bind(status, id, this.tenantId)
        .run();
      return this.alerts.get(id);
    },
    delete: async (id: string) => {
      await this.db
        .prepare("DELETE FROM alerts WHERE id=? AND tenant_id=?")
        .bind(id, this.tenantId)
        .run();
    },
    deleteMany: async (ids: string[]) => {
      if (ids.length) await this.db.batch(ids.map((id) => this.db.prepare("DELETE FROM alerts WHERE id=? AND tenant_id=?").bind(id, this.tenantId)));
    },
    applyDerivedChanges: async (deletedIds: string[], inserted: Alert[]) => {
      for (let index = 0; index < deletedIds.length; index += 100) {
        const ids = deletedIds.slice(index, index + 100);
        await this.db.prepare(`DELETE FROM alerts WHERE tenant_id=? AND id IN (${ids.map(() => "?").join(",")})`).bind(this.tenantId, ...ids).run();
      }
      for (let index = 0; index < inserted.length; index += 100) {
        const alerts = inserted.slice(index, index + 100).map((alert) => [alert.id, alert.kind, alert.productId, alert.storeId, alert.status, alert.createdAt]);
        await this.db.prepare("INSERT INTO alerts (id,kind,product_id,store_id,status,created_at,tenant_id) SELECT json_extract(value,'$[0]'),json_extract(value,'$[1]'),json_extract(value,'$[2]'),json_extract(value,'$[3]'),json_extract(value,'$[4]'),json_extract(value,'$[5]'),? FROM json_each(?) ORDER BY CAST(key AS INTEGER)").bind(this.tenantId, JSON.stringify(alerts)).run();
      }
    },
  };
  orders = {
    list: async () => {
      const rows = await this.all<Order & { linesJson: string }>(
        "SELECT o.id,o.store_id storeId,o.status,o.supplier,o.created_at createdAt,o.display_number displayNumber,COALESCE((SELECT json_group_array(json_object('productId',product_id,'quantity',quantity,'unitPrice',unit_price)) FROM (SELECT product_id,quantity,unit_price FROM order_lines WHERE order_id=o.id ORDER BY rowid)),'[]') linesJson FROM orders o WHERE o.tenant_id=? ORDER BY o.rowid",
        this.tenantId,
      );
      let legacyRank = 0;
      return rows.map(({ linesJson, ...order }) => {
        const lines = JSON.parse(linesJson) as OrderLine[];
        if (order.displayNumber !== null && order.displayNumber !== undefined) return { ...order, lines };
        legacyRank += 1;
        return { ...order, displayNumber: `O-${String(legacyRank).padStart(3, "0")}`, lines };
      });
    },
    nextOrderNumber: async () =>
      this.all<{ maximum: number }>(
        "SELECT MAX((SELECT COUNT(*) FROM orders WHERE display_number IS NULL),COALESCE((SELECT MAX(CAST(substr(display_number,3) AS INTEGER)) FROM orders WHERE display_number GLOB 'O-[0-9]*'),0)) + 1 maximum",
      ).then((rows) => rows[0]?.maximum ?? 1),
    get: async (id: string) =>
      this.all<Order>(
        "SELECT id,store_id storeId,status,supplier,created_at createdAt,display_number displayNumber FROM orders WHERE id=? AND tenant_id=?",
        id,
        this.tenantId,
      ).then(async (rows) =>
        rows[0] ? { ...rows[0], lines: await this.orderLines(id) } : undefined,
      ),
    save: async (v: Order) => {
      await this.db
        .prepare(
          "INSERT INTO orders (id,store_id,status,supplier,created_at,tenant_id,display_number) VALUES(?,?,?,?,?,?,?)",
        )
        .bind(v.id, v.storeId, v.status, v.supplier, v.createdAt, this.tenantId, v.displayNumber ?? null)
        .run();
      for (const l of v.lines)
        await this.db
          .prepare("INSERT INTO order_lines VALUES(?,?,?,?)")
          .bind(v.id, l.productId, l.quantity, l.unitPrice)
          .run();
    },
    update: async (v: Order) => {
      await this.db
        .prepare("UPDATE orders SET status=? WHERE id=? AND tenant_id=?")
        .bind(v.status, v.id, this.tenantId)
        .run();
    },
  };
  vouchers = {
    list: async () => {
      const rows = await this.all<Voucher & { linesJson: string }>(
        "SELECT v.id,v.supplier,v.type,v.date,v.total,v.status,v.store_id storeId,v.order_id orderId,COALESCE((SELECT json_group_array(json_object('name',name,'quantity',quantity,'unitPrice',unit_price)) FROM (SELECT name,quantity,unit_price FROM voucher_lines WHERE voucher_id=v.id ORDER BY rowid)),'[]') linesJson FROM vouchers v WHERE v.tenant_id=? ORDER BY v.rowid",
        this.tenantId,
      );
      return rows.map(({ linesJson, ...voucher }) => ({
        ...voucher,
        lines: JSON.parse(linesJson) as VoucherLine[],
      }));
    },
    get: async (id: string) =>
      this.all<Voucher>(
        "SELECT id,supplier,type,date,total,status,store_id storeId,order_id orderId FROM vouchers WHERE id=? AND tenant_id=?",
        id,
        this.tenantId,
      ).then(async (rows) =>
        rows[0]
          ? { ...rows[0], lines: await this.voucherLines(id) }
          : undefined,
      ),
    save: async (v: Voucher) => {
      await this.db
        .prepare(
          "INSERT INTO vouchers (id,supplier,type,date,total,status,store_id,order_id,tenant_id) VALUES(?,?,?,?,?,?,?,?,?)",
        )
        .bind(
          v.id,
          v.supplier,
          v.type,
          v.date,
          v.total,
          v.status,
          v.storeId ?? null,
          v.orderId ?? null,
          this.tenantId,
        )
        .run();
      for (const l of v.lines)
        await this.db
          .prepare("INSERT INTO voucher_lines VALUES(?,?,?,?)")
          .bind(v.id, l.name, l.quantity, l.unitPrice)
          .run();
    },
    update: async (v: Voucher) => {
      await this.db
        .prepare(
          "UPDATE vouchers SET status=?,order_id=?,store_id=? WHERE id=? AND tenant_id=?",
        )
        .bind(
          v.status,
          v.orderId ?? null,
          v.storeId ?? null,
          v.id,
          this.tenantId,
        )
        .run();
    },
    saveFile: async (id: string, mime: string, body: ArrayBuffer) => {
      await this.db
        .prepare("INSERT OR REPLACE INTO voucher_files VALUES(?,?,?,?)")
        .bind(id, mime, body.byteLength, encodeFile(body))
        .run();
    },
    getFile: async (id: string) =>
      this.db
        .prepare(
          "SELECT mime,body FROM voucher_files WHERE voucher_id=? AND EXISTS (SELECT 1 FROM vouchers WHERE vouchers.id=voucher_files.voucher_id AND vouchers.tenant_id=?)",
        )
        .bind(id, this.tenantId)
        .first<{ mime: string; body: string }>()
        .then((file) =>
          file ? { ...file, body: decodeFile(file.body) } : undefined,
        ),
  };
  purchaseReceipts = { list: async (storeId: string, productId: string) => this.all<PurchaseReceipt>("SELECT id,store_id storeId,product_id productId,ordered_on orderedOn,received_on receivedOn,quantity,supplier_name supplierName FROM purchase_receipts WHERE tenant_id=? AND store_id=? AND product_id=? ORDER BY received_on DESC,id ASC", this.tenantId, storeId, productId) };
  purchaseCosts = {
    list: async (): Promise<PurchaseCost[]> =>
      this.all<PurchaseCost>(
        "SELECT product_id productId,unit_cost unitCost,arrived_on arrivedOn FROM purchase_costs WHERE tenant_id=?",
        this.tenantId,
      ),
    apply: async (cost: PurchaseCost) => {
      await this.db
        .prepare(
          "INSERT INTO purchase_costs (tenant_id,product_id,unit_cost,arrived_on) VALUES(?,?,?,?) ON CONFLICT(tenant_id,product_id) DO UPDATE SET unit_cost=excluded.unit_cost, arrived_on=excluded.arrived_on WHERE excluded.arrived_on >= purchase_costs.arrived_on",
        )
        .bind(this.tenantId, cost.productId, cost.unitCost, cost.arrivedOn)
        .run();
    },
    replaceAll: async (costs: PurchaseCost[]) => {
      const insertStatements = costs.map((cost) =>
        this.db
          .prepare(
            "INSERT INTO purchase_costs (tenant_id,product_id,unit_cost,arrived_on) VALUES(?,?,?,?)",
          )
          .bind(this.tenantId, cost.productId, cost.unitCost, cost.arrivedOn),
      );
      const deleteStatement = this.db
        .prepare("DELETE FROM purchase_costs WHERE tenant_id=?")
        .bind(this.tenantId);
      await this.db.batch([deleteStatement, ...insertStatements]);
    },
    isRebuilt: async (): Promise<boolean> =>
      Boolean(
        await this.db
          .prepare("SELECT 1 FROM purchase_cost_rebuilds WHERE tenant_id=?")
          .bind(this.tenantId)
          .first(),
      ),
    markRebuilt: async (rebuiltAt: string) => {
      await this.db
        .prepare(
          "INSERT OR REPLACE INTO purchase_cost_rebuilds (tenant_id,rebuilt_at) VALUES(?,?)",
        )
        .bind(this.tenantId, rebuiltAt)
        .run();
    },
  };
  imports = {
    listPurchaseCsvs: async (): Promise<string[]> =>
      (
        await this.all<{ csv: string }>(
          "SELECT csv FROM imports WHERE tenant_id=? AND kind='smaregi-purchase' ORDER BY created_at,rowid",
          this.tenantId,
        )
      ).map((row) => row.csv),
    listAppliedSourceKeys: async (): Promise<string[]> =>
      (
        await this.all<{ sourceKey: string }>(
          "SELECT source_key sourceKey FROM imported_lines WHERE tenant_id=?",
          this.tenantId,
        )
      ).map((row) => row.sourceKey),
    record: async (
      kind: string,
      csv: string,
      inserted: number,
      rejected: number,
    ) => {
      await this.db
        .prepare(
          "INSERT INTO imports (id,kind,csv,inserted,rejected,created_at,tenant_id) VALUES(?,?,?,?,?,?,?)",
        )
        .bind(
          crypto.randomUUID(),
          kind,
          csv,
          inserted,
          rejected,
          new Date().toISOString(),
          this.tenantId,
        )
        .run();
    },
    assertImportLineScope: async () => {},
    applyImportLine: async (input: ImportLineWrite) => {
      const existing = await this.db
        .prepare(
          "SELECT 1 FROM imported_lines WHERE tenant_id=? AND source_key=? LIMIT 1",
        )
        .bind(this.tenantId, input.sourceKey)
        .first();
      if (existing) return "duplicate" as const;
      const delta = input.kind === "purchase" ? input.quantity : -input.quantity;
      const statements = [];
      if (input.kind === "purchase") statements.push(this.db.prepare("INSERT INTO purchase_receipts(tenant_id,id,store_id,product_id,ordered_on,received_on,quantity,supplier_name) VALUES(?,?,?,?,?,?,?,?)").bind(this.tenantId, input.sourceKey, input.storeId, input.productId, input.orderedOn, input.date, input.quantity, null));
      if (input.kind === "sale")
        statements.push(
          this.db
            .prepare(
              "INSERT INTO sales_daily (store_id,product_id,sold_on,quantity,amount,tenant_id) VALUES(?,?,?,?,?,?) ON CONFLICT(store_id,product_id,sold_on) DO UPDATE SET quantity=sales_daily.quantity+excluded.quantity, amount=CASE WHEN sales_daily.amount IS NULL OR excluded.amount IS NULL THEN NULL ELSE sales_daily.amount+excluded.amount END",
            )
            .bind(
              input.storeId,
              input.productId,
              input.date,
              input.quantity,
              input.amount ?? null,
              this.tenantId,
            ),
          this.db
            .prepare(
              "INSERT INTO sales_daily_weekday (store_id,product_id,sold_on,quantity,amount,tenant_id) VALUES(?,?,?,?,?,?) ON CONFLICT(store_id,product_id,sold_on) DO UPDATE SET quantity=sales_daily_weekday.quantity+excluded.quantity, amount=CASE WHEN sales_daily_weekday.amount IS NULL OR excluded.amount IS NULL THEN NULL ELSE sales_daily_weekday.amount+excluded.amount END",
            )
            .bind(
              input.storeId,
              input.productId,
              input.date,
              input.quantity,
              input.amount ?? null,
              this.tenantId,
            ),
          ...(await this.salesYearStatements(input.productId, input.date)),
        );
      statements.push(
        this.db
          .prepare(
            "INSERT INTO stock_snapshots (store_id,product_id,on_hand,in_transit,on_order,as_of,tenant_id) VALUES(?,?,?,?,?,?,?) ON CONFLICT(store_id,product_id) DO UPDATE SET on_hand=stock_snapshots.on_hand+?, as_of=CASE WHEN stock_snapshots.as_of>? THEN stock_snapshots.as_of ELSE ? END",
          )
          .bind(
            input.storeId,
            input.productId,
            delta,
            0,
            0,
            input.date,
            this.tenantId,
            delta,
            input.date,
            input.date,
          ),
      );
      statements.push(this.db.prepare("INSERT INTO stock_movements(tenant_id,store_id,product_id,occurred_on,kind,on_hand_delta,in_transit_delta,on_order_delta) VALUES(?,?,?,?,?,?,?,?)").bind(this.tenantId, input.storeId, input.productId, input.date, input.kind, delta, 0, 0));
      statements.push(
        this.db
          .prepare(
            "INSERT INTO imported_lines(tenant_id,source_key,format,imported_at) VALUES(?,?,?,?)",
          )
          .bind(this.tenantId, input.sourceKey, input.format, input.importedAt),
      );
      try {
        await this.db.batch(statements);
      } catch (error) {
        if (String(error).includes("UNIQUE constraint failed"))
          return "duplicate" as const;
        throw error;
      }
      this.allStocksCache = undefined;
      this.salesSummaryCache.clear();
      this.fullSalesSummaryCache.clear();
      return "applied" as const;
    },
  };
  get actions(): ActionLogRepository {
    return new D1ActionLog(this.db, this.tenantId);
  }
  orgUnits = {
    listAll: async () =>
      this.all<OrgUnit>(
        "SELECT id,tenant_id tenantId,parent_id parentId,name,kind FROM org_units WHERE tenant_id=? ORDER BY rowid",
        this.tenantId,
      ),
    findById: async (id: string) =>
      this.db
        .prepare(
          "SELECT id,tenant_id tenantId,parent_id parentId,name,kind FROM org_units WHERE id=? AND tenant_id=?",
        )
        .bind(id, this.tenantId)
        .first<OrgUnit>()
        .then((unit) => unit ?? null),
    create: async (unit: OrgUnit) => {
      await this.db
        .prepare(
          "INSERT INTO org_units (id,tenant_id,parent_id,name,kind) VALUES(?,?,?,?,?)",
        )
        .bind(unit.id, unit.tenantId, unit.parentId, unit.name, unit.kind)
        .run();
    },
    update: async (unit: OrgUnit) => {
      await this.db
        .prepare(
          "UPDATE org_units SET name=?,kind=? WHERE id=? AND tenant_id=?",
        )
        .bind(unit.name, unit.kind, unit.id, this.tenantId)
        .run();
    },
    move: async (id: string, parentId: string) => {
      await this.db
        .prepare("UPDATE org_units SET parent_id=? WHERE id=? AND tenant_id=?")
        .bind(parentId, id, this.tenantId)
        .run();
    },
    remove: async (id: string) => {
      await this.db
        .prepare("DELETE FROM org_units WHERE id=? AND tenant_id=?")
        .bind(id, this.tenantId)
        .run();
    },
    hasChildren: async (id: string) =>
      (await this.db
        .prepare(
          "SELECT 1 FROM org_units WHERE parent_id=? AND tenant_id=? LIMIT 1",
        )
        .bind(id, this.tenantId)
        .first()) !== null,
    hasMemberships: async (id: string) =>
      (await this.db
        .prepare(
          "SELECT 1 FROM user_org_units u JOIN org_units o ON o.id=u.org_unit_id WHERE u.org_unit_id=? AND o.tenant_id=? LIMIT 1",
        )
        .bind(id, this.tenantId)
        .first()) !== null,
    setSetting: async (orgUnitId: string, key: string, value: string) => {
      await this.db
        .prepare(
          "INSERT OR REPLACE INTO org_unit_settings (tenant_id,org_unit_id,key,value) VALUES(?,?,?,?)",
        )
        .bind(this.tenantId, orgUnitId, key, value)
        .run();
    },
  };
}
