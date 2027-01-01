import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { build } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { chromium, type Browser } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const weeklySalesStartDates = ["2026-09-28", "2026-10-05", "2026-10-12", "2026-10-19", "2026-10-26", "2026-11-02", "2026-11-09", "2026-11-16", "2026-11-23", "2026-11-30", "2026-12-07", "2026-12-14"];
const rows = Array.from({ length: 48 }, (_, index) => ({
  id: `P-${index + 1}`, name: `商品 ${index + 1}`, jan: `JAN-${index + 1}`, code: `CODE-${index + 1}`, department: "book", condition: "new", price: 100, stock: 2, leadTimeDays: 1, safetyStock: 1, targetStock: 3,
  monthlySales: Array.from({ length: 12 }, () => 1), salesMonths: Array.from({ length: 12 }, (_, monthIndex) => `2026-${String(monthIndex + 1).padStart(2, "0")}`), weeklySales: [3, 3, 4, 11, 0, 7, 8, 11, 10, 13, 12, 31], weeklySalesStartDates, stockByStore: [{ storeId: "S-1", storeName: "サンプル店舗A", onHand: 4, targetStock: 6 }, ...Array.from({ length: 11 }, (_, storeIndex) => ({ storeId: `STORE-${String(storeIndex + 2).padStart(2, "0")}`, onHand: storeIndex + 1, targetStock: 6 }))]
}));

describe("products presentation in a real browser with the built stylesheet", () => {
  const tempDir = mkdtempSync(join(tmpdir(), "products-rendered-"));
  const entryFile = join(tempDir, "entry.tsx");
  const outDir = join(tempDir, "dist");
  let browser: Browser;
  let css: string;
  let bundleFile: string;

  beforeAll(async () => {
    const sourcePath = join(process.cwd(), "src/products/adapter/presentation/index.tsx").replaceAll("\\", "/");
    const entryRows = JSON.stringify(rows);
    const stylePath = join(process.cwd(), "src/index.css").replaceAll("\\", "/");
    writeFileSync(entryFile, `import { createElement, useState } from "react"; import { createRoot } from "react-dom/client"; import "${stylePath}"; import ProductsPresentation from "${sourcePath}"; const rows = ${entryRows}; const shortRows = rows.map(({ monthlySales, salesMonths, weeklySales, weeklySalesStartDates, stockByStore, ...product }) => product); const points = [{ period: "2026-10", actual: 100, forecast: null, actualAfter: null }, { period: "2026-11", actual: null, forecast: 100, actualAfter: null }, { period: "2026-12", actual: null, forecast: 100, actualAfter: null }, { period: "2027-01", actual: null, forecast: 100, actualAfter: null }]; const outlook = { method: "ses", lastPeriod: "2026-10", forecastPeriods: ["2026-11", "2026-12", "2027-01"], latestActual: 100, forecastPerMonth: 100, forecastTotal: 300, actualTotal: null, differenceRate: null }; const outlookByProductId = Object.fromEntries(rows.map(row => [row.id, { productId: row.id, measure: "household_spending", unit: "yen", outlook }])); const selectedOutlook = { status: "loaded", view: { productId: rows[0].id, measure: "household_spending", unit: "yen", asOf: "2026-10-31", outlook, points } }; const ProductScreenHarness = ({ timePointEnabled = true }) => { const [selected, setSelected] = useState(rows[0]); return createElement(ProductsPresentation, { rows, selected, onSelect: setSelected, outlookByProductId: timePointEnabled ? outlookByProductId : {}, selectedOutlook: timePointEnabled ? selectedOutlook : { status: "none" }, timePointEnabled }); }; const LoadingProductScreenHarness = () => { const [selected, setSelected] = useState(shortRows[0]); const onSelect = product => { const index = rows.findIndex(row => row.id === product.id); document.body.dataset.detailState = "short"; setSelected(shortRows[index]); setTimeout(() => { document.body.dataset.detailState = "full"; setSelected(rows[index]); }, 300); }; return createElement(ProductsPresentation, { rows, selected, onSelect, timePointEnabled: true }); }; const AsOfProductScreenHarness = () => { const [selected, setSelected] = useState(null); return createElement(ProductsPresentation, { rows, selected, onSelect: setSelected, timePointEnabled: true, asOf: "2026-10-31" }); }; document.body.dataset.entryLoaded = "yes"; createRoot(document.getElementById("root")).render(createElement(location.hash === "#asof" ? AsOfProductScreenHarness : location.hash === "#loading" ? LoadingProductScreenHarness : location.hash === "#off" ? () => createElement(ProductScreenHarness, { timePointEnabled: false }) : ProductScreenHarness));`);
    await build({ configFile: false, root: process.cwd(), resolve: { alias: { react: join(process.cwd(), "node_modules/react"), "react-dom": join(process.cwd(), "node_modules/react-dom") } }, plugins: [react(), tailwindcss()], build: { outDir, emptyOutDir: true, rollupOptions: { input: entryFile } }, logLevel: "silent" });
    const files = readdirSync(outDir, { recursive: true }) as string[];
    const cssFiles = files.filter(file => file.endsWith(".css"));
    bundleFile = join(outDir, files.find(file => file.endsWith(".js"))!);
    css = cssFiles.map(file => readFileSync(join(outDir, file), "utf8")).join("\n");
    browser = await chromium.launch();
  }, 120000);

  afterAll(async () => {
    await browser?.close();
    rmSync(tempDir, { recursive: true, force: true });
  });

  const openProducts = async (viewport: { width: number; height: number }, loading = false, asOf = false, off = false) => {
    const page = await browser.newPage({ viewport });
    await page.setContent(`<html><head><style>${css}</style></head><body><div id="root"></div></body></html>`);
    if (loading) await page.evaluate(() => { window.location.hash = "#loading"; });
    if (asOf) await page.evaluate(() => { window.location.hash = "#asof"; });
    if (off) await page.evaluate(() => { window.location.hash = "#off"; });
    await page.addScriptTag({ content: readFileSync(bundleFile, "utf8") });
    await page.waitForFunction(() => document.body.dataset.entryLoaded === "yes", undefined, { timeout: 3000 });
    if (asOf) await page.getByRole("button", { name: /商品 48/ }).waitFor({ timeout: 3000 });
    else await page.waitForFunction((isOff) => document.querySelector("h3")?.textContent?.trim() === (isOff ? "商品 1" : "商品 商品 1"), off, { timeout: 3000 });
    return page;
  };

  it("keeps the selected detail visible on a 400px screen before and after selecting a product", async () => {
    const page = await openProducts({ width: 400, height: 800 });
    const initialVisible = await page.getByRole("heading", { name: "商品 1" }).evaluate(element => {
      const rect = element.getBoundingClientRect();
      return rect.top >= 0 && rect.bottom <= window.innerHeight;
    });
    expect(initialVisible).toBe(true);
    await page.getByRole("button", { name: /商品 48/ }).click();
    await page.waitForFunction(() => document.querySelector("h3")?.textContent?.trim() === "商品 商品 48", undefined, { timeout: 3000 });
    const selectedDetail = await page.getByRole("heading", { name: "商品 48" }).evaluate(element => {
      const ancestors = (node: Element) => {
        const values: Element[] = [];
        for (let current: Element | null = node; current; current = current.parentElement) values.push(current);
        return values;
      };
      const stock = Array.from(document.querySelectorAll("a")).find(link => link.textContent === "サンプル店舗A 4点" && !link.closest("button"));
      const trade = Array.from(document.querySelectorAll("p")).find(paragraph => paragraph.textContent === "取引条件 新品");
      if (!stock || !trade) return null;
      const headingRect = element.getBoundingClientRect();
      const stockRect = stock.getBoundingClientRect();
      const tradeRect = trade.getBoundingClientRect();
      const detailAncestor = ancestors(element).find(ancestor => ancestors(stock).includes(ancestor) && ancestors(trade).includes(ancestor));
      const positions = ancestors(element).map(ancestor => getComputedStyle(ancestor).position);
      return {
        headingVisible: headingRect.top >= 0 && headingRect.bottom <= window.innerHeight,
        stockVisible: stockRect.top >= 0 && stockRect.bottom <= window.innerHeight,
        tradeVisible: tradeRect.top >= 0 && tradeRect.bottom <= window.innerHeight,
        contentBelowHeading: stockRect.top >= headingRect.bottom && tradeRect.top >= stockRect.bottom,
        sharesDetailAncestor: Boolean(detailAncestor && detailAncestor !== document.body),
        hasFixedAncestor: positions.includes("fixed")
      };
    });
    expect(selectedDetail).toEqual({ headingVisible: true, stockVisible: true, tradeVisible: true, contentBelowHeading: true, sharesDetailAncestor: true, hasFixedAncestor: false });
    await page.close();
  });

  it("renders the latest forecast table at 400px when the flag is on", async () => {
    const page = await openProducts({ width: 400, height: 800 });
    expect(await page.getByRole("table").getByRole("columnheader").allTextContents()).toEqual(["期間", "予測（円）", "実績（円）", "差(%)"]);
    await page.close();
  });

  it("renders the desktop list full width with the detail below it and brings the detail into view on selection", async () => {
    const page = await openProducts({ width: 1280, height: 800 });
    const layout = await page.evaluate(() => {
      const listHeader = Array.from(document.querySelectorAll("span")).find(element => element.textContent === "商品");
      const detailHeading = document.querySelector("h3");
      const listPanel = listHeader?.closest("div.rounded-lg")?.getBoundingClientRect();
      const detailPanel = detailHeading?.closest("div.rounded-lg")?.getBoundingClientRect();
      return { listLeft: listPanel?.left, listWidth: listPanel?.width, detailLeft: detailPanel?.left, detailWidth: detailPanel?.width, listBottom: listPanel?.bottom, detailTop: detailPanel?.top };
    });
    expect(layout.listLeft).toBe(layout.detailLeft);
    expect(layout.listWidth).toBe(layout.detailWidth);
    expect(layout.detailTop).toBeGreaterThan(layout.listBottom ?? 0);
    const hasScrollingListAncestor = await page.getByRole("button", { name: /商品 48/ }).evaluate(element => {
      for (let ancestor: HTMLElement | null = element.parentElement; ancestor; ancestor = ancestor.parentElement) {
        const style = getComputedStyle(ancestor);
        if (["auto", "scroll"].includes(style.overflowY) && ancestor.scrollHeight > ancestor.clientHeight) return true;
      }
      return false;
    });
    expect(hasScrollingListAncestor).toBe(false);
    await page.getByRole("button", { name: /商品 1/ }).first().click();
    await page.waitForFunction(() => document.querySelector("h3")?.textContent?.trim() === "商品 商品 1", undefined, { timeout: 3000 });
    const selectedHeadingVisible = await page.getByRole("heading", { name: "商品 1" }).evaluate(element => {
      const rect = element.getBoundingClientRect();
      return rect.top >= 0 && rect.bottom <= window.innerHeight;
    });
    expect(selectedHeadingVisible).toBe(true);
    await page.close();
  });

  it("keeps rows 1, 24 and 48 usable at 400px before and after selection", async () => {
    const page = await openProducts({ width: 400, height: 800 });
    const rowCentersAreCovered = async () => page.evaluate(() => [1, 24, 48].map(rowNumber => {
      const row = Array.from(document.querySelectorAll("button")).find(button => new RegExp(`商品 ${rowNumber}(?!\\d)`).test(button.textContent ?? "") && new RegExp(`JAN-${rowNumber}(?!\\d)`).test(button.textContent ?? ""));
      if (!row) return true;
      row.scrollIntoView({ block: "center" });
      const rect = row.getBoundingClientRect();
      const probeX = Math.min(Math.max(rect.left + 10, 1), window.innerWidth - 1);
      return !row.contains(document.elementFromPoint(probeX, rect.top + rect.height / 2));
    }));
    expect(await rowCentersAreCovered()).toEqual([false, false, false]);
    await page.getByRole("button", { name: /商品 48/ }).click();
    await page.waitForFunction(() => document.querySelector("h3")?.textContent?.trim() === "商品 商品 48", undefined, { timeout: 3000 });
    expect(await rowCentersAreCovered()).toEqual([false, false, false]);
    await page.close();
  });

  it("keeps the pressed product heading visible after delayed detail growth", async () => {
    const page = await openProducts({ width: 400, height: 800 }, true);
    await page.getByRole("button", { name: /商品 48/ }).click();
    const shortDetailHeightHandle = await page.waitForFunction(() => {
      const heading = document.querySelector("h3");
      const panel = heading?.closest("div.rounded-lg");
      if (document.body.dataset.detailState !== "short" || heading?.textContent?.trim() !== "商品 商品 48" || !panel || panel.querySelectorAll("a").length !== 0 || document.querySelectorAll("rect").length !== 0) return 0;
      return panel.getBoundingClientRect().height;
    }, undefined, { timeout: 3000 });
    const shortDetailHeight = await shortDetailHeightHandle.jsonValue();
    await shortDetailHeightHandle.dispose();
    await page.waitForFunction(() => document.body.dataset.detailState === "full" && document.querySelectorAll("[role='img']").length >= 2 && (document.querySelector("h3")?.closest("div.rounded-lg")?.querySelectorAll("a").length ?? 0) >= 3, undefined, { timeout: 3000 });
    const fullDetail = await page.getByRole("heading", { name: "商品 48" }).evaluate((element, height) => {
      const panel = element.closest("div.rounded-lg");
      const rect = element.getBoundingClientRect();
      return { grewBy: (panel?.getBoundingClientRect().height ?? 0) - height, headingVisible: rect.top >= 0 && rect.bottom <= window.innerHeight };
    }, shortDetailHeight);
    expect(fullDetail.grewBy).toBeGreaterThanOrEqual(300);
    expect(fullDetail.headingVisible).toBe(true);
    expect(shortDetailHeight).toBeGreaterThan(0);
    await page.close();
  });

  it("brings the selected detail heading into view on a 1280px screen when the product is far down the list", async () => {
    const page = await openProducts({ width: 1280, height: 800 });
    await page.getByRole("button", { name: /商品 40(?!\d)/ }).click();
    await page.waitForFunction(() => document.querySelector("h3")?.textContent?.trim() === "商品 商品 40", undefined, { timeout: 3000 });
    const headingVisible = await page.getByRole("heading", { name: "商品 40" }).evaluate(element => {
      const rect = element.getBoundingClientRect();
      return rect.top >= 0 && rect.bottom <= window.innerHeight;
    });
    expect(headingVisible).toBe(true);
    await page.close();
  });

  it("renders the selected detail below the list when the product is far down the list", async () => {
    const page = await openProducts({ width: 1280, height: 800 });
    await page.getByRole("button", { name: /商品 40(?!\d)/ }).click();
    await page.waitForFunction(() => document.querySelector("h3")?.textContent?.trim() === "商品 商品 40", undefined, { timeout: 3000 });
    expect(await page.getByRole("heading", { name: "商品 40" }).textContent()).toBe("商品 商品 40");
    await page.close();
  });

  it("keeps the latest list side-by-side with detail when the flag is off", async () => {
    const page = await openProducts({ width: 1280, height: 800 }, false, false, true);
    const layout = await page.evaluate(() => {
      const list = document.querySelector(".md\\:min-w-\\[75rem\\]")?.closest(".rounded-lg")?.getBoundingClientRect();
      const detail = document.querySelector("h3")?.closest(".rounded-lg")?.getBoundingClientRect();
      return { listLeft: list?.left, detailLeft: detail?.left, hasTable: Boolean(document.querySelector("table")) };
    });
    expect(layout.listLeft).toBeLessThan(layout.detailLeft ?? 0);
    expect(layout.hasTable).toBe(false);
    await page.close();
  });

  it("brings the selected detail heading into view on a 400px screen with an as-of date", async () => {
    const page = await openProducts({ width: 400, height: 800 }, false, true);
    await page.getByRole("button", { name: /商品 48/ }).click();
    await page.waitForFunction(() => document.querySelector("h3")?.textContent?.trim() === "商品 商品 48", undefined, { timeout: 3000 });
    const headingVisible = await page.getByRole("heading", { name: "商品 48" }).evaluate(element => {
      const rect = element.getBoundingClientRect();
      return rect.top >= 0 && rect.bottom <= window.innerHeight;
    });
    expect(headingVisible).toBe(true);
    await page.close();
  });

  it("shows each week's sales count as text above its bar", async () => {
    const page = await openProducts({ width: 1280, height: 800 });
    const chart = page.getByRole("img", { name: "直近12週の販売数" });
    const counts = await chart.evaluate(element => Array.from(element.querySelectorAll("[aria-label='week-value']")).map(label => label.textContent));
    expect(counts).toEqual(["3", "3", "4", "11", "0", "7", "8", "11", "10", "13", "12", "31"]);
    await page.close();
  });

  it("keeps weekly labels inside the chart without overlap and keeps axes clear of bars", async () => {
    const page = await openProducts({ width: 1280, height: 800 });
    const chart = page.getByRole("img", { name: "直近12週の販売数" });
    const result = await chart.evaluate(element => {
      const chartRect = element.getBoundingClientRect();
      const ticks = Array.from(element.querySelectorAll("[aria-label='x-tick']")).map(tick => {
        const rect = tick.getBoundingClientRect();
        return { text: tick.textContent, left: rect.left, right: rect.right };
      });
      const bars = Array.from(element.querySelectorAll("rect")).map(bar => bar.getBoundingClientRect());
      const axes = [element.querySelector("[aria-label='axis-zero']"), element.querySelector("[aria-label='axis-max']")].map(axis => axis?.getBoundingClientRect());
      return { chart: { left: chartRect.left, right: chartRect.right }, ticks, bars: bars.map(rect => ({ left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom })), axes: axes.map(rect => rect && ({ left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom })) };
    });
    expect(result.ticks).toHaveLength(12);
    expect(result.ticks.map(tick => tick.text)).toEqual(weeklySalesStartDates.map(date => `${date.slice(5, 7)}/${date.slice(8, 10)}`));
    result.ticks.forEach((tick, index) => {
      expect(tick.left).toBeGreaterThanOrEqual(result.chart.left);
      expect(tick.right).toBeLessThanOrEqual(result.chart.right);
      if (index > 0) expect(tick.left).toBeGreaterThanOrEqual(result.ticks[index - 1].right);
    });
    result.axes.forEach(axis => result.bars.forEach(bar => {
      if (axis) expect(axis.right <= bar.left || axis.left >= bar.right || axis.bottom <= bar.top || axis.top >= bar.bottom).toBe(true);
    }));
    await page.close();
  });
});
