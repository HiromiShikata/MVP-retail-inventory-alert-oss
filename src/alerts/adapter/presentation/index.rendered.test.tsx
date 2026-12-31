import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { renderToString } from "react-dom/server";
import { build } from "vite";
import { chromium, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { AlertsPresentation } from "./index";

const alertBase = { productId: "P-1", storeId: "S-1", stockDays: 3, createdAt: "2026-12-18" };
const rows = [
  { ...alertBase, id: "stagnation-open", kind: "stagnation" as const, status: "未対応" as const },
  { ...alertBase, id: "return-open", kind: "return-deadline" as const, status: "未対応" as const },
];
const props = {
  rows,
  products: [{ id: "P-1", name: "中古トレカ 拡張パック・星の守護者 限定版セット", jan: "9784000000001", code: "C-001", department: "book", condition: "new", price: 100, leadTimeDays: 1, safetyStock: 1, targetStock: 2 }],
  stores: [{ id: "S-1", name: "サンプル店舗A 本・コミック", departments: [] }],
  summary: { sellThroughRate: null, crossRatio: null, productsWithoutCostCount: 0 },
  onSelect: vi.fn(), onUpdate: vi.fn(), onCreateOrder: vi.fn(), onSavePrice: vi.fn(), orderMessage: "", priceMessage: ""
};

const shell = (html: string) =>
  `<div style="display:flex;min-height:100vh"><aside style="width:224px;flex-shrink:0"></aside><main class="min-w-0 flex-1 p-4 md:p-8">${html}</main></div>`;

describe("alerts list rendered in a real browser beside the app menu", () => {
  const outDir = mkdtempSync(join(tmpdir(), "alerts-layout-rendered-"));
  let browser: Browser;
  let page: Page;
  let css: string;
  let html: string;
  beforeAll(async () => {
    await build({ logLevel: "silent", build: { outDir, emptyOutDir: true } });
    const assets = join(outDir, "assets");
    css = readdirSync(assets)
      .filter((file) => file.endsWith(".css"))
      .map((file) => readFileSync(join(assets, file), "utf8"))
      .join("\n");
    vi.stubGlobal("location", { hash: "#/alerts" });
    html = shell(renderToString(<AlertsPresentation {...props} selected={rows[0]} />));
    browser = await chromium.launch();
    page = await browser.newPage();
  }, 120000);
  afterAll(async () => {
    await browser?.close();
    rmSync(outDir, { recursive: true, force: true });
    vi.unstubAllGlobals();
  });

  it.each([
    ["412x915", 412, 915],
    ["1024x900", 1024, 900],
    ["1280x800", 1280, 800],
  ])("does not push the page wider than the viewport at %s", async (_label, width, height) => {
    await page.setViewportSize({ width, height });
    await page.setContent(`<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1.0"><style>${css}</style></head><body>${html}</body></html>`);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });
});
