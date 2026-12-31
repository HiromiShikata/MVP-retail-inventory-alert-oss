import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { renderToString } from "react-dom/server";
import { build } from "vite";
import { chromium, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { AlertsPresentation } from "./adapter/presentation";

const alertBase = { productId: "P-1", storeId: "S-1", stockDays: 3, createdAt: "2026-12-18" };
const rows = [
  { ...alertBase, id: "stagnation-open", kind: "stagnation" as const, status: "未対応" as const },
  { ...alertBase, id: "return-open", kind: "return-deadline" as const, status: "未対応" as const },
  { ...alertBase, id: "stagnation-handled", kind: "stagnation" as const, status: "対応済み" as const }
];
const props = {
  rows,
  products: [{ id: "P-1", name: "商品", jan: "J", code: "C", department: "book", condition: "new", price: 100, leadTimeDays: 1, safetyStock: 1, targetStock: 2 }],
  stores: [{ id: "S-1", name: "店舗", departments: [] }],
  summary: { sellThroughRate: null, crossRatio: null, productsWithoutCostCount: 0 },
  onSelect: vi.fn(), onUpdate: vi.fn(), onCreateOrder: vi.fn(), onSavePrice: vi.fn(), orderMessage: "", priceMessage: ""
};

describe("alerts rendered in a real browser with the built stylesheet", () => {
  const outDir = mkdtempSync(join(tmpdir(), "alerts-rendered-"));
  let browser: Browser;
  let page: Page;
  beforeAll(async () => {
    await build({ logLevel: "silent", build: { outDir, emptyOutDir: true } });
    const assets = join(outDir, "assets");
    const css = readdirSync(assets).filter((file) => file.endsWith(".css")).map((file) => readFileSync(join(assets, file), "utf8")).join("\n");
    browser = await chromium.launch();
    page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    vi.stubGlobal("location", { hash: "#/alerts" });
    const html = renderToString(<AlertsPresentation {...props} selected={rows[0]} />);
    await page.setContent(`<!doctype html><html><head><style>${css}</style></head><body>${html}</body></html>`);
  }, 120000);
  afterAll(async () => {
    await browser?.close();
    rmSync(outDir, { recursive: true, force: true });
  });

  const badgeStyle = (rowIndex: number, label: string) => page.evaluate(([index, text]) => {
    const row = Array.from(document.querySelectorAll("button")).filter((button) => button.textContent?.includes("商品"))[Number(index)];
    const badge = Array.from(row.querySelectorAll("span")).filter((element) => element.textContent === text).pop()!;
    const style = getComputedStyle(badge);
    const icon = getComputedStyle(badge.querySelector("svg")!);
    return { borderWidth: style.borderTopWidth, borderColor: style.borderTopColor, color: style.color, iconColor: icon.color };
  }, [rowIndex, label] as const);

  it.each([
    [0, "返品期限"],
    [1, "滞留"]
  ])("draws the %i-th row's %s badge with the rendered approved border, text and icon colours", async (rowIndex, label) => {
    const style = await badgeStyle(rowIndex, label);
    expect(style.borderWidth).toBe("1px");
    expect(style.borderColor).toBe("rgb(143, 143, 143)");
    expect(style.color).toBe("rgb(43, 43, 43)");
    expect(style.iconColor).toBe("rgb(92, 92, 92)");
  });

  it("draws the handled badge without a border", async () => {
    const style = await badgeStyle(2, "滞留");
    expect(style.borderWidth).toBe("0px");
  });

  it("renders handled rows visibly muted compared with unhandled rows", async () => {
    const opacities = await page.evaluate(() => Array.from(document.querySelectorAll("button")).filter((button) => button.textContent?.includes("商品")).map((button) => getComputedStyle(button).opacity));
    expect(opacities).toEqual(["1", "1", "0.6"]);
  });
});
