import { chromium, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { totpCodeAtCounter, totpCounterAt } from "../src/server/domain/totp";
import { getWorker } from "./workerContext";

const password = process.env.E2E_SHARED_PASSWORD ?? "";
if (password === "") throw new Error("E2E_SHARED_PASSWORD is set by the e2e global setup");
const ownerId = "fictional-owner";
const tenantUserId = "fictional-tenant-user";
const tenantName = "サンプル商店";

const lastTotpCounterBySecret = new Map<string, number>();

const totpCodeForSubmission = async (secret: string) => {
  const normalizedSecret = secret.trim();
  const lastCounter = lastTotpCounterBySecret.get(normalizedSecret) ?? -1;
  await expect
    .poll(() => totpCounterAt(Date.now()) + 1 >= lastCounter + 1, {
      timeout: 40_000,
      interval: 100,
    })
    .toBe(true);
  const currentCounter = totpCounterAt(Date.now());
  const counter = Math.max(lastCounter + 1, currentCounter);
  lastTotpCounterBySecret.set(normalizedSecret, counter);
  return totpCodeAtCounter(normalizedSecret, counter);
};

const submitTotpCode = async (page: Page, secret: string, buttonName: string) => {
  await page.getByLabel("認証コード").fill(await totpCodeForSubmission(secret));
  await page.getByRole("button", { name: buttonName }).click();
};

const login = async (page: Page, id: string) => {
  await page.getByLabel("ID").fill(id);
  await page.getByLabel("パスワード").fill(password);
  await page.getByRole("button", { name: "ログイン" }).click();
};

const dashboard = (page: Page) => page.getByRole("heading", { name: "ダッシュボード" }).waitFor({ state: "visible" });

const reachDashboard = async (page: Page) => {
  await page.getByRole("button", { name: "ログアウト" }).waitFor({ state: "visible" });
  await page.getByRole("button", { name: "ダッシュボード" }).click();
  await dashboard(page);
};

const expectOwnCompanyHeader = async (page: Page) => {
  const header = page.getByRole("banner");
  const headerText = await header.innerText();
  expect(headerText).toContain(tenantName);
  expect(headerText).not.toContain("株式会社サンプル");
};

describe("two-factor authentication local worker golden paths", () => {
  let browser: Browser;
  beforeAll(async () => {
    browser = await chromium.launch({ headless: true });
  });
  afterAll(async () => {
    await browser.close();
  });

  test("SAAS_ENABLED on lets the owner enroll, verify again, and enroll a required tenant user", async () => {
    const server = getWorker(true);
    const page = await browser.newPage();
    try {
      await page.goto(`http://127.0.0.1:${server.port}`);
      await login(page, ownerId);
      await dashboard(page);
      await page.getByRole("button", { name: "アカウント" }).click();
      await page.getByLabel("パスワード").fill(password);
      await page.getByRole("button", { name: "登録を始める" }).click();
      const ownerSecret = await page.locator("p.font-mono").innerText();
      await submitTotpCode(page, ownerSecret, "登録");
      await page.getByRole("heading", { name: "リカバリーコード" }).waitFor({ state: "visible" });
      await page.getByRole("button", { name: "保存しました" }).click();
      await page.getByRole("button", { name: "セキュリティ" }).click();
      await page.getByRole("switch", { name: "二要素認証を必須にする" }).click();
      await page.getByRole("button", { name: "ログアウト" }).click();
      await login(page, ownerId);
      await submitTotpCode(page, ownerSecret, "確認");
      await reachDashboard(page);
      await expectOwnCompanyHeader(page);
      await page.getByRole("button", { name: "ログアウト" }).click();
      await login(page, tenantUserId);
      const tenantSecret = await page.locator("p.font-mono").innerText();
      await submitTotpCode(page, tenantSecret, "登録");
      await page.getByRole("heading", { name: "リカバリーコード" }).waitFor({ state: "visible" });
      await page.getByRole("button", { name: "保存しました" }).click();
      await reachDashboard(page);
      await expectOwnCompanyHeader(page);
    } finally {
      await page.close();
    }
  });

  test("SAAS_ENABLED off logs straight in without two-factor UI", async () => {
    const server = getWorker(false);
    const page = await browser.newPage();
    try {
      await page.goto(`http://127.0.0.1:${server.port}`);
      await login(page, ownerId);
      await reachDashboard(page);
      expect(await page.getByRole("button", { name: "アカウント" }).count()).toBe(0);
      expect(await page.getByRole("button", { name: "セキュリティ" }).count()).toBe(0);
    } finally {
      await page.close();
    }
  });
});
