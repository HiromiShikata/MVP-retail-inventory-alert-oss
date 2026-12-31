/** @vitest-environment node */
import { describe, expect, it } from "vitest";
import worker from "./index";
import type { Env } from "../server/composition";

const webhookRequest = () => new Request("https://test.local/api/billing/webhook", { method: "POST", headers: { "stripe-signature": "t=1,v1=00" }, body: "{}" });
const env = (values: Partial<Env>): Env => ({ DB: {} as D1Database, ASSETS: { fetch: async () => new Response("asset") }, ...values });

describe("worker entry billing wiring", () => {
  it("answers 400 to an unsigned webhook when SaaS is on and the secret is set", async () => {
    const response = await worker.fetch(webhookRequest(), env({ SAAS_ENABLED: "true", STRIPE_WEBHOOK_SECRET: "whsec_entry" }));
    expect(response.status).toBe(400);
  });

  it("fails the webhook with a server error when SaaS is on but the secret is missing", async () => {
    const response = await worker.fetch(webhookRequest(), env({ SAAS_ENABLED: "true" }));
    expect(response.status).toBe(500);
  });

  it("does not serve billing routes when SaaS is off", async () => {
    const response = await worker.fetch(webhookRequest(), env({ SAAS_ENABLED: "false", STRIPE_WEBHOOK_SECRET: "whsec_entry" }));
    expect(response.status).not.toBe(400);
    expect(response.status).not.toBe(500);
  });
});
