import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { renderToString } from "react-dom/server";
import { build } from "vite";
import { chromium, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import ProductsPresentation from "./index";
import type { Product } from "../../../server/domain/types";

const rows: Product[] = [
  {
    id: "P-003",
    name: "サンプル商品B",
    jan: "4900000000003",
    code: "P003",
    department: "game",
    condition: "used",
    price: 6980,
    stock: 51,
    leadTimeDays: 2,
    safetyStock: 3,
    targetStock: 8,
    tradeTerm: "中古買取",
    recent4WeeksSales: 203,
    previous4WeeksSales: 210,
    stockByStore: [{ storeId: "S-1", storeName: "サンプル店舗A", onHand: 51, targetStock: 8 }],
  },
  {
    id: "P-015", name: "サンプル商品D", jan: "4900000000015", code: "P015", department: "game", condition: "used", price: 5980, stock: 18, leadTimeDays: 2, safetyStock: 3, targetStock: 8, tradeTerm: "中古買取", recent4WeeksSales: 96, previous4WeeksSales: 88,
    stockByStore: [{ storeId: "S-2", storeName: "サンプル店舗B", onHand: 18, targetStock: 8 }],
  },
  {
    id: "P-027", name: "サンプル商品C", jan: "4900000000027", code: "P027", department: "game", condition: "new", price: 8780, stock: 9, leadTimeDays: 2, safetyStock: 3, targetStock: 8, tradeTerm: "常備寄託", recent4WeeksSales: 41, previous4WeeksSales: 45,
    stockByStore: [{ storeId: "S-3", storeName: "サンプル店舗A", onHand: 9, targetStock: 8 }],
  },
];

const outlook = {
  method: "ses" as const,
  lastPeriod: "2026-10",
  forecastPeriods: ["2026-11", "2026-12", "2027-01"],
  latestActual: 203,
  forecastPerMonth: 2.71,
  forecastTotal: 8.14,
  actualTotal: 210,
  differenceRate: 2483.7,
};

const demandForecast = {
  status: "loaded" as const,
  view: {
    trend: {
      state: "ok" as const,
      term: "サンプル商品A",
      fetchedAt: "2026-12-24T00:00:00.000Z",
      weeks: Array.from({ length: 52 }, (_, index) => ({
        weekStart: new Date(Date.UTC(2025, 0, 5 + index * 7)).toISOString().slice(0, 10),
        value: 52,
      })),
    },
    forecast: {
      annualDaily: 8.14,
      regularDaily: 1.88,
      correction: { state: "ok" as const, factor: 0.87 },
      correctedDaily: 1.64,
    },
  },
};

describe("product list layout regression coverage", () => {
  const outDir = mkdtempSync(join(tmpdir(), "products-forecast-regression-"));
  let browser: Browser;
  let page: Page;
  let productionStatePage: Page;

  beforeAll(async () => {
    await build({ logLevel: "silent", build: { outDir, emptyOutDir: true } });
    const assets = join(outDir, "assets");
    const css = readdirSync(assets)
      .filter((file) => file.endsWith(".css"))
      .map((file) => readFileSync(join(assets, file), "utf8"))
      .join("\n");
    browser = await chromium.launch();
    page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const html = renderToString(<main id="screen" style={{ width: "958px" }}><ProductsPresentation rows={rows} selected={rows[0]} onSelect={() => {}} timePointEnabled demandForecast={demandForecast} /></main>);
    await page.setContent(`<!doctype html><html><head><style>${css}</style></head><body style="margin:0"><div style="padding:32px">${html}</div></body></html>`);
    productionStatePage = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const productionHtml = renderToString(
      <main id="screen" style={{ width: "958px" }}>
        <ProductsPresentation
          rows={rows}
          selected={rows[0]}
          onSelect={() => {}}
          timePointEnabled
          demandForecast={demandForecast}
          outlookByProductId={Object.fromEntries(rows.map((row) => [row.id, { productId: row.id, measure: "sales_quantity" as const, unit: "piece" as const, outlook }]))}
          selectedOutlook={{
            status: "loaded",
            view: {
              productId: rows[0].id,
              measure: "sales_quantity",
              unit: "piece",
              asOf: "2026-10-31",
              outlook,
              points: [
                { period: "2026-10", actual: 203, forecast: null, actualAfter: null },
                { period: "2026-11", actual: null, forecast: 2.71, actualAfter: null },
                { period: "2026-12", actual: null, forecast: 2.71, actualAfter: null },
                { period: "2027-01", actual: null, forecast: 2.72, actualAfter: null },
              ],
            },
          }}
        />
      </main>,
    );
    await productionStatePage.setContent(`<!doctype html><html><head><style>${css}</style></head><body style="margin:0"><div style="padding:32px">${productionHtml}</div></body></html>`);
  }, 120000);

  afterAll(async () => {
    await browser?.close();
    rmSync(outDir, { recursive: true, force: true });
  });

  it("fits the product list container at a 1280px viewport without horizontal overflow", async () => {
    const overflow = await page.evaluate(() => {
      const header = [...document.querySelectorAll<HTMLElement>("[class*='grid']")].find((element) => element.children.length >= 9 && element.children[0]?.textContent === "商品");
      const frame = header?.closest<HTMLElement>("[class*='overflow-']");
      return frame ? { scrollWidth: frame.scrollWidth, clientWidth: frame.clientWidth } : null;
    });
    expect(overflow).not.toBeNull();
    expect(overflow!.scrollWidth).toBeLessThanOrEqual(overflow!.clientWidth);
  });

  it("aligns product forecast headers with the first data row in the production state", async () => {
    const alignment = await productionStatePage.evaluate(() => {
      const header = [...document.querySelectorAll<HTMLElement>("[class*='grid']")].find(
        (element) => element.children.length === 10 && element.children[0]?.textContent === "商品",
      );
      const row = header?.parentElement?.querySelector<HTMLElement>("button");
      if (!header || !row) return null;
      return [...header.children].map((headerCell, index) => ({
        headerLeft: headerCell.getBoundingClientRect().left,
        dataLeft: row.children[index]!.getBoundingClientRect().left,
      }));
    });
    expect(alignment).not.toBeNull();
    for (const { headerLeft, dataLeft } of alignment!) {
      expect(Math.abs(dataLeft - headerLeft)).toBeLessThanOrEqual(1);
    }
  });

});
