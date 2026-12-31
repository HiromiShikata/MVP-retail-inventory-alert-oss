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
  await page.getByRole("heading", { name: "商品", exact: true }).waitFor({ state: "visible" });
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
      await page.goto(`http://127.0.0.1:${server.port}`);
      await login(page);
      const forecastResponse = enabled ? page.waitForResponse((response) => new URL(response.url()).pathname === "/api/products/P-001/demand-forecast") : undefined;
      await visitProducts(page);
      if (enabled) {
        await page.getByRole("heading", { name: "需要予測", exact: true }).waitFor({ state: "visible" });
        await page.getByText("Google トレンド 週次（52週）", { exact: true }).waitFor({ state: "visible" });
        await page.getByText("直近4週販売数 週次", { exact: true }).waitFor({ state: "visible" });
        expect((await forecastResponse)?.status()).toBe(expectedDemandForecastStatus);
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
});
