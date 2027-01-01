import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { getWorker } from "./workerContext";

const password = process.env.E2E_SHARED_PASSWORD ?? "";
if (password === "") throw new Error("E2E_SHARED_PASSWORD is set by the e2e global setup");
const ownerId = "fictional-audit-owner";
const roleName = "監査確認ロール";
const login = async (page: Page) => {
  await page.getByLabel("ID").fill(ownerId);
  await page.getByLabel("パスワード").fill(password);
  await page.getByRole("button", { name: "ログイン" }).click();
};

const dashboard = (page: Page) => page.getByRole("heading", { name: "ダッシュボード" }).waitFor({ state: "visible" });

const openRoles = async (page: Page) => {
  await page.getByRole("button", { name: "ロール" }).click();
  await page.getByRole("heading", { name: "ロール" }).waitFor({ state: "visible" });
};

const failureArtifactRoot = join(process.cwd(), "e2e-artifacts");

const saveFailureArtifacts = async (page: Page, name: string, auditLogResponses: string[]) => {
  const dir = join(failureArtifactRoot, name);
  await mkdir(dir, { recursive: true });
  await page.screenshot({ path: join(dir, "screen.png"), fullPage: true });
  await writeFile(join(dir, "audit-log-responses.txt"), auditLogResponses.join("\n---\n"));
};

describe("audit logs local worker golden paths", () => {
  let browser: Browser;
  beforeAll(async () => {
    browser = await chromium.launch({ headless: true });
  });
  afterAll(async () => {
    await browser.close();
  });

  test("SAAS_ENABLED on lets the owner create a role and filter audit logs", async () => {
    const server = getWorker(true);
    const page = await browser.newPage();
    const auditLogResponses: string[] = [];
    page.on("response", (response) => {
      if (response.request().method() === "GET" && new URL(response.url()).pathname === "/api/audit-logs") {
        response
          .text()
          .then((body) => auditLogResponses.push(`${response.status()} ${body}`))
          .catch((error: unknown) => auditLogResponses.push(`body unreadable: ${String(error)}`));
      }
    });
    try {
      await page.goto(`http://127.0.0.1:${server.port}`);
      await login(page);
      await dashboard(page);
      await openRoles(page);
      await page.getByRole("link", { name: "ロールを作成" }).click();
      await page.getByRole("heading", { name: "ロール" }).waitFor({ state: "visible" });
      await page.getByLabel("ロール名").fill(roleName);
      await page.getByRole("button", { name: "保存" }).click();
      await page.getByText(roleName).waitFor({ state: "visible" });
      await page.getByRole("button", { name: "監査ログ" }).click();
      await page.getByRole("heading", { name: "監査ログ" }).waitFor({ state: "visible" });
      const rows = page.locator("tbody tr");
      await expect.poll(() => rows.filter({ hasText: "ロールの変更" }).count()).toBeGreaterThan(0);
      await expect.poll(() => rows.filter({ hasText: "ログイン" }).count()).toBeGreaterThan(0);
      await page.getByLabel("操作の種類").selectOption("role");
      await expect.poll(() => rows.filter({ hasText: "ロールの変更" }).count()).toBeGreaterThan(0);
      await expect.poll(() => rows.filter({ hasText: "ログイン" }).count()).toBe(0);
    } catch (error) {
      await saveFailureArtifacts(page, "audit-logs-role-change", auditLogResponses);
      throw error;
    } finally {
      await page.close();
    }
  });

  test("SAAS_ENABLED off hides audit logs and its permission while dashboard navigation works", async () => {
    const server = getWorker(false);
    const page = await browser.newPage();
    try {
      await page.goto(`http://127.0.0.1:${server.port}`);
      await login(page);
      await dashboard(page);
      await expect.poll(() => page.getByRole("button", { name: "監査ログ" }).count()).toBe(0);
      await openRoles(page);
      await page.getByRole("link", { name: "Owner" }).click();
      await page.getByRole("heading", { name: "ロール" }).waitFor({ state: "visible" });
      await expect.poll(() => page.getByLabel("監査ログの閲覧").count()).toBe(0);
      await page.getByRole("button", { name: "ダッシュボード" }).click();
      await dashboard(page);
    } finally {
      await page.close();
    }
  });
});
