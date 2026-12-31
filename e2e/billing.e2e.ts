import { createHmac } from "node:crypto";
import { chromium, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, test } from "vitest";
import { getWorker } from "./workerContext";

const password = "e2e-shared-password";
const ownerId = "fictional-owner";
const webhookSecret = "whsec_e2e_local";

const login = async (page: Page) => {
  await page.getByLabel("ID").fill(ownerId);
  await page.getByLabel("パスワード").fill(password);
  await page.getByRole("button", { name: "ログイン" }).click();
  await page
    .getByRole("heading", { name: "ダッシュボード" })
    .waitFor({ state: "visible" });
};

const stripeEvent = (
  id: string,
  created: number,
  type: string,
  object: Record<string, unknown>,
) => JSON.stringify({ id, created, type, data: { object } });

const signedWebhook = (body: string) => {
  const timestamp = Math.floor(Date.now() / 1000);
  const signature = createHmac("sha256", webhookSecret)
    .update(`${timestamp}.${body}`)
    .digest("hex");
  return { signature: `t=${timestamp},v1=${signature}` };
};

const postWebhook = async (page: Page, body: string) => {
  const { signature } = signedWebhook(body);
  return page.evaluate(
    async ({ body: requestBody, signature: requestSignature }) => {
      const response = await fetch("/api/billing/webhook", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "stripe-signature": requestSignature,
        },
        body: requestBody,
      });
      return {
        status: response.status,
        body: (await response.json()) as unknown,
      };
    },
    { body, signature },
  );
};

const getProductsStatus = async (page: Page) =>
  page.evaluate(async () => (await fetch("/api/products")).status);

describe("billing local worker golden paths", () => {
  let browser: Browser;

  beforeAll(async () => {
    browser = await chromium.launch({ headless: true });
  });

  afterAll(async () => {
    await browser.close();
  });

  test("SAAS_ENABLED on starts from checkout, stops after payment failure, and stops at period end", async () => {
    const page = await browser.newPage();
    try {
      await page.goto(`http://127.0.0.1:${getWorker(true).port}`);
      await login(page);
      const now = Math.floor(Date.now() / 1000);
      const checkout = await postWebhook(
        page,
        stripeEvent("evt_e2e_checkout", now - 3, "checkout.session.completed", {
          mode: "subscription",
          client_reference_id: "T-TWO-FACTOR",
          customer: "cus_e2e",
          subscription: "sub_e2e",
        }),
      );
      expect(checkout).toEqual({
        status: 200,
        body: { received: true, result: "applied" },
      });
      expect(await getProductsStatus(page)).not.toBe(402);

      const paymentFailed = await postWebhook(
        page,
        stripeEvent(
          "evt_e2e_payment_failed",
          now - 2,
          "invoice.payment_failed",
          { subscription: "sub_e2e" },
        ),
      );
      expect(paymentFailed).toEqual({
        status: 200,
        body: { received: true, result: "applied" },
      });
      expect(await getProductsStatus(page)).toBe(402);

      const invoicePaid = await postWebhook(
        page,
        stripeEvent("evt_e2e_invoice_paid", now - 1, "invoice.paid", {
          subscription: "sub_e2e",
          lines: { data: [{ period: { end: now + 86_400 } }] },
        }),
      );
      expect(invoicePaid).toEqual({
        status: 200,
        body: { received: true, result: "applied" },
      });
      expect(await getProductsStatus(page)).not.toBe(402);

      const periodEnd = await postWebhook(
        page,
        stripeEvent(
          "evt_e2e_period_end",
          now,
          "customer.subscription.updated",
          {
            id: "sub_e2e",
            cancel_at_period_end: true,
            items: { data: [{ current_period_end: now - 1 }] },
          },
        ),
      );
      expect(periodEnd).toEqual({
        status: 200,
        body: { received: true, result: "applied" },
      });
      expect(await getProductsStatus(page)).toBe(402);
    } finally {
      await page.close();
    }
  });

  test("SAAS_ENABLED off leaves billing routes unapplied and business APIs available", async () => {
    const page = await browser.newPage();
    try {
      await page.goto(`http://127.0.0.1:${getWorker(false).port}`);
      await login(page);
      const webhook = await postWebhook(
        page,
        stripeEvent(
          "evt_e2e_off",
          Math.floor(Date.now() / 1000),
          "checkout.session.completed",
          {
            mode: "subscription",
            client_reference_id: "T-TWO-FACTOR",
            customer: "cus_e2e_off",
            subscription: "sub_e2e_off",
          },
        ),
      );
      expect(webhook.status).toBe(404);
      expect(await getProductsStatus(page)).not.toBe(402);
    } finally {
      await page.close();
    }
  });
});
