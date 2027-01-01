import { chromium, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { getWorker } from "./workerContext";

const password = process.env.E2E_SHARED_PASSWORD ?? "";
if (password === "") throw new Error("E2E_SHARED_PASSWORD is set by the e2e global setup");
const login = async (page: Page) => {
  await page.getByLabel("ID").fill("fictional-demand-owner");
  await page.getByLabel("パスワード").fill(password);
  await page.getByRole("button", { name: "ログイン" }).click();
};
const visitProducts = async (page: Page) => {
  await page.getByRole("heading", { name: "ダッシュボード" }).waitFor({ state: "visible" });
  await page.getByRole("button", { name: "商品" }).click();
  const clickedAt = Date.now();
  await page.getByRole("heading", { name: "商品", exact: true }).waitFor({ state: "visible" });
  console.log(`TIMING heading ${Date.now() - clickedAt}`);
  await expect.poll(() => page.getByRole("button", { name: /サンプル商品A/ }).innerText()).toContain("¥1,200");
  await page.getByRole("button", { name: /サンプル商品A/ }).click();
};
const responseBodies = (page: Page) => {
  const bodies = new Map<string, unknown>();
  page.on("response", async (response) => {
    const path = new URL(response.url()).pathname;
    if (["/api/products", "/api/alerts", "/api/products/P-001/demand-forecast"].includes(path)) bodies.set(path, { status: response.status(), body: await response.json().catch(() => null) });
  });
  return bodies;
};

const measureProductList = (page: Page) => page.evaluate(() => {
  const header = [...document.querySelectorAll<HTMLElement>(".md\\:grid")].find((element) => [...element.children].some((child) => child.textContent === "差(%)"));
  const scroller = header?.parentElement?.parentElement;
  if (!header || !scroller) return null;
  const box = (element: Element) => {
    const rect = element.getBoundingClientRect();
    return { left: rect.left, right: rect.right };
  };
  const rows = [...header.parentElement!.querySelectorAll("button")].map((row) => [...row.children].map(box));
  return {
    frame: box(scroller),
    scrollWidth: scroller.scrollWidth,
    clientWidth: scroller.clientWidth,
    headerTexts: [...header.children].map((child) => child.textContent),
    lines: [[...header.children].map(box), ...rows],
  };
});
const expectProductListInsideFrame = async (page: Page) => {
  const measured = await measureProductList(page);
  expect(measured).not.toBeNull();
  if (measured === null) return;
  expect(measured.scrollWidth).toBeLessThanOrEqual(measured.clientWidth);
  expect(measured.headerTexts).toHaveLength(10);
  expect(measured.lines.length).toBeGreaterThan(1);
  for (const cells of measured.lines) {
    expect(cells).toHaveLength(10);
    cells.forEach((cell, index) => {
      expect(cell.left).toBeGreaterThanOrEqual(measured.frame.left - 0.5);
      expect(cell.right).toBeLessThanOrEqual(measured.frame.right + 0.5);
      if (index > 0) expect(cell.left).toBeGreaterThanOrEqual(cells[index - 1]!.right - 0.5);
    });
  }
};
const stressProductList = async (page: Page) => {
  await page.route((url) => new URL(url).pathname === "/api/products", async (route) => {
    const response = await route.fetch();
    const rows = (await response.json()) as Array<Record<string, unknown>>;
    await route.fulfill({
      response,
      json: rows.map((row) => ({
        ...row,
        price: 9999999,
        stock: 99999,
        recent4WeeksSales: 99999,
        stockByStore: Array.isArray(row.stockByStore)
          ? row.stockByStore.map((stock: Record<string, unknown>) => ({ ...stock, storeName: "長い店舗名の例 サンプル店舗ABCDEFGHIJKLMNOPQRSTUVWXYZ", onHand: 99999 }))
          : row.stockByStore,
      })),
    });
  });
};

describe("demand forecast flag golden path", () => {
  let browser: Browser;
  beforeAll(async () => { browser = await chromium.launch({ headless: true }); });
  afterAll(async () => { await browser.close(); });

  test.each([
    { enabled: true, expectedDemandForecastStatus: 200 },
    { enabled: false, expectedDemandForecastStatus: 404 },
  ])("keeps the full product path flag=$enabled", async ({ enabled, expectedDemandForecastStatus }) => {
    const page = await browser.newPage();
    const bodies = responseBodies(page);
    const server = getWorker(true, enabled);
    try {
      if (enabled) await page.setViewportSize({ width: 1280, height: 800 });
      const startedAt = Date.now();
      page.on("request", (request) => { const path = new URL(request.url()).pathname; if (path.startsWith("/api/")) console.log(`TIMING ${enabled} ${Date.now() - startedAt} start ${path}`); });
      page.on("requestfinished", (request) => { const path = new URL(request.url()).pathname; if (path.startsWith("/api/")) console.log(`TIMING ${enabled} ${Date.now() - startedAt} end ${path} ${Math.round(request.timing().responseEnd)}`); });
      await page.goto(`http://127.0.0.1:${server.port}`);
      await login(page);
      const forecastResponse = enabled ? page.waitForResponse((response) => new URL(response.url()).pathname === "/api/products/P-001/demand-forecast") : undefined;
      await visitProducts(page);
      if (enabled) {
        await page.getByRole("heading", { name: "需要予測", exact: true }).waitFor({ state: "visible" });
        await page.getByText("Google トレンド 週次（52週）", { exact: true }).waitFor({ state: "visible" });
        await page.getByText("直近4週販売数 週次", { exact: true }).waitFor({ state: "visible" });
        expect((await forecastResponse)?.status()).toBe(expectedDemandForecastStatus);
        await expectProductListInsideFrame(page);
      } else {
        await expect.poll(() => page.getByRole("heading", { name: "需要予測", exact: true }).count()).toBe(0);
        await expect.poll(() => page.getByText("Google トレンド 週次（52週）", { exact: true }).count()).toBe(0);
        await expect.poll(() => page.getByText("直近4週販売数 週次", { exact: true }).count()).toBe(0);
        const products = bodies.get("/api/products") as { status: number; body?: Array<Record<string, unknown>> } | undefined;
        const product = products?.body?.find((row) => row.id === "P-001");
        expect(products?.status).toBe(200);
        expect(product).toEqual(expect.objectContaining({ id: "P-001", name: "サンプル商品A", code: "C-001", jan: "9780000003218", department: "本・コミック", condition: "new", price: 1200, leadTimeDays: 7, unitCost: null }));
        expect(typeof product?.safetyStock).toBe("number");
        expect(typeof product?.targetStock).toBe("number");
        expect(products?.body?.some((row) => "recent4WeeksSales" in row || "previous4WeeksSales" in row)).toBe(false);
        const alerts = bodies.get("/api/alerts") as { status: number; body?: Array<Record<string, unknown>> } | undefined;
        expect(alerts?.status).toBe(200);
        expect(alerts?.body?.length).toBeGreaterThan(0);
        expect(alerts?.body?.some((row) => "recent4WeeksSales" in row || "previous4WeeksSales" in row)).toBe(false);
      }
    } finally { await page.close(); }
  });

  test.each([1280, 1440, 1920])("keeps the product list inside its frame with long values at %ipx", async (width) => {
    const page = await browser.newPage();
    const server = getWorker(true, true);
    try {
      await page.setViewportSize({ width, height: 800 });
      await stressProductList(page);
      await page.goto(`http://127.0.0.1:${server.port}`);
      await login(page);
      await page.getByRole("heading", { name: "ダッシュボード" }).waitFor({ state: "visible" });
      await page.getByRole("button", { name: "商品" }).click();
      await page.getByRole("heading", { name: "商品", exact: true }).waitFor({ state: "visible" });
      await page.getByText("¥9,999,999").first().waitFor({ state: "visible" });
      await expectProductListInsideFrame(page);
    } finally {
      await page.unrouteAll({ behavior: "ignoreErrors" });
      await page.close();
    }
  });
});
