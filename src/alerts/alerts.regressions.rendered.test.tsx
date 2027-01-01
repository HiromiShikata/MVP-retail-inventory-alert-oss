import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { renderToString } from "react-dom/server";
import { build } from "vite";
import { chromium, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { AlertsPresentation } from "./adapter/presentation";

const alerts = [
  { id: "alert-1", productId: "P-1", storeId: "S-1", kind: "shortage-risk" as const, status: "未対応" as const, stockDays: 3, createdAt: "2026-12-18", returnDeadline: "2027-01-15", price: 6900, purchaseAmount: 4200, profitAmount: 2700 },
  { id: "alert-2", productId: "P-2", storeId: "S-2", kind: "reorder-point-breach" as const, status: "未対応" as const, stockDays: 5, createdAt: "2026-12-17", returnDeadline: "2027-01-20", price: 6900, purchaseAmount: 4100, profitAmount: 2800 },
  { id: "alert-3", productId: "P-3", storeId: "S-3", kind: "price-drift" as const, status: "対応中" as const, stockDays: 8, createdAt: "2026-12-16", returnDeadline: "2027-01-25", price: 6900, purchaseAmount: 4000, profitAmount: 2900 },
];
const props = {
  rows: alerts,
  products: [
    { id: "P-1", name: "サンプル商品A", jan: "4900000000001", code: "P001", department: "stationery", condition: "new", price: 6900, leadTimeDays: 2, safetyStock: 3, targetStock: 8, recent4WeeksSales: 28, previous4WeeksSales: 28 },
    { id: "P-2", name: "サンプル商品B", jan: "4900000000002", code: "P002", department: "game", condition: "used", price: 6900, leadTimeDays: 2, safetyStock: 3, targetStock: 8, recent4WeeksSales: 18, previous4WeeksSales: 12 },
    { id: "P-3", name: "サンプル商品C", jan: "4900000000003", code: "P003", department: "game", condition: "new", price: 6900, leadTimeDays: 2, safetyStock: 3, targetStock: 8, recent4WeeksSales: 11, previous4WeeksSales: 14 },
  ],
  stores: [{ id: "S-1", name: "サンプル店舗A", departments: [] }, { id: "S-2", name: "サンプル店舗B", departments: [] }, { id: "S-3", name: "サンプル店舗A", departments: [] }],
  summary: { sellThroughRate: 0.4, crossRatio: 1.2, productsWithoutCostCount: 0, stockoutRate: 0.1 },
  onSelect: vi.fn(), onUpdate: vi.fn(), onCreateOrder: vi.fn(), onSavePrice: vi.fn(), orderMessage: "", priceMessage: "",
};

describe("alerts desktop layout regression coverage", () => {
  const outDir = mkdtempSync(join(tmpdir(), "alerts-regression-"));
  let browser: Browser;
  let page: Page;

  beforeAll(async () => {
    await build({ logLevel: "silent", build: { outDir, emptyOutDir: true } });
    const assets = join(outDir, "assets");
    const css = readdirSync(assets).filter((file) => file.endsWith(".css")).map((file) => readFileSync(join(assets, file), "utf8")).join("\n");
    browser = await chromium.launch();
    page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    vi.stubGlobal("location", { hash: "#/alerts" });
    const html = renderToString(<main id="screen" style={{ width: "958px" }}><AlertsPresentation {...props} selected={alerts[0]} activeTab="procurement" /></main>);
    await page.setContent(`<!doctype html><html><head><style>${css}</style></head><body style="margin:0"><div style="padding:32px">${html}</div></body></html>`);
  }, 120000);

  afterAll(async () => {
    await browser?.close();
    rmSync(outDir, { recursive: true, force: true });
  });

  it("fits the alerts table and keeps the status badge inside its container at a 1280px viewport", async () => {
    const result = await page.evaluate(() => {
      const header = [...document.querySelectorAll<HTMLElement>("[class*='grid']")].find((element) => element.children.length >= 8 && element.children[0]?.textContent === "商品・店舗");
      const frame = header?.closest<HTMLElement>(".overflow-x-auto") ?? header?.parentElement;
      const badge = [...document.querySelectorAll<HTMLElement>("span")].find((element) => element.textContent?.trim() === "未対応");
      return frame && badge ? { scrollWidth: frame.scrollWidth, clientWidth: frame.clientWidth, badgeRight: badge.getBoundingClientRect().right, frameRight: frame.getBoundingClientRect().right } : null;
    });
    expect(result).not.toBeNull();
    expect(result!.scrollWidth).toBeLessThanOrEqual(result!.clientWidth);
    expect(result!.badgeRight).toBeLessThanOrEqual(result!.frameRight);
  });
});
