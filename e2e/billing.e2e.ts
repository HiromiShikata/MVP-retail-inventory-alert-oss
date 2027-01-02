import { chromium, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, describe, test } from "vitest";
import { getWorker } from "./workerContext";

const password = process.env.E2E_SHARED_PASSWORD ?? "";
if (password === "") throw new Error("E2E_SHARED_PASSWORD is set by the e2e global setup");
const ownerId = "fictional-billing-owner";

const login = async (page: Page) => {
  await page.getByLabel("ID").fill(ownerId);
  await page.getByLabel("パスワード").fill(password);
  await page.getByRole("button", { name: "ログイン" }).click();
  await page
    .getByRole("heading", { name: "ダッシュボード" })
    .waitFor({ state: "visible" });
};

describe("billing local worker UI flows", () => {
  let browser: Browser;

  beforeAll(async () => {
    browser = await chromium.launch({ headless: true });
  });

  afterAll(async () => {
    await browser.close();
  });

  test("SAAS_ENABLED on: the owner logs in and reaches the dashboard", async () => {
    const page = await browser.newPage();
    try {
      await page.goto(`http://127.0.0.1:${getWorker(true).port}`);
      await login(page);
    } finally {
      await page.close();
    }
  });

  test("SAAS_ENABLED off: the owner logs in and reaches the dashboard", async () => {
    const page = await browser.newPage();
    try {
      await page.goto(`http://127.0.0.1:${getWorker(false).port}`);
      await login(page);
    } finally {
      await page.close();
    }
  });
});
