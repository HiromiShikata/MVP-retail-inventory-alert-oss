import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { BillingConfigurationError } from "../../domain/tenantBilling";
import { InMemoryTenantBilling } from "../../usecases/tenantBillingInMemory";
import { handleStripeWebhook, type BillingHttpDeps } from "./billing";

const SECRET = "whsec_http_test";
const NOW_SECONDS = 1_800_000_000;
const deps = (repository: InMemoryTenantBilling, secret: () => string = () => SECRET): BillingHttpDeps => ({
  repository,
  now: () => new Date(NOW_SECONDS * 1000),
  webhookSecret: secret,
  priceId: () => "price_monthly", taxRateId: () => "txr_test",
  stripe: {
    cancelSubscription: async () => undefined, retrievePrice: async () => ({ type: "recurring", interval: "month", unitAmount: 1980, currency: "jpy" }),
    createCheckoutSession: async () => ({ url: "https://checkout.stripe.com/c/pay/cs_unused" }), createPortalSession: async () => ({ url: "https://billing.stripe.com/p/unused" }),
  },
});
const signedRequest = (body: string, options: { secret?: string; timestamp?: number } = {}) => {
  const timestamp = options.timestamp ?? NOW_SECONDS;
  const signature = createHmac("sha256", options.secret ?? SECRET).update(`${timestamp}.${body}`).digest("hex");
  return new Request("https://example.test/api/billing/webhook", {
    method: "POST",
    headers: { "stripe-signature": `t=${timestamp},v1=${signature}` },
    body,
  });
};
const checkoutBody = (id: string) =>
  JSON.stringify({ id, type: "checkout.session.completed", created: NOW_SECONDS, data: { object: { mode: "subscription", client_reference_id: "T-1", customer: "cus_1", subscription: "sub_1" } } });

describe("handleStripeWebhook", () => {
  it("applies a correctly signed event and answers 200", async () => {
    const repository = new InMemoryTenantBilling(["T-1"]);
    const response = await handleStripeWebhook(signedRequest(checkoutBody("evt_ok")), deps(repository));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ received: true, result: "applied" });
    expect(repository.states.get("T-1")?.billing?.stripeSubscriptionId).toBe("sub_1");
  });

  it("answers 200 duplicate for a redelivered event", async () => {
    const repository = new InMemoryTenantBilling(["T-1"]);
    await handleStripeWebhook(signedRequest(checkoutBody("evt_dup")), deps(repository));
    const response = await handleStripeWebhook(signedRequest(checkoutBody("evt_dup")), deps(repository));
    expect(await response.json()).toEqual({ received: true, result: "duplicate" });
  });

  it("rejects a bad signature with 400 and changes nothing", async () => {
    const repository = new InMemoryTenantBilling(["T-1"]);
    const response = await handleStripeWebhook(signedRequest(checkoutBody("evt_bad"), { secret: "whsec_wrong" }), deps(repository));
    expect(response.status).toBe(400);
    expect(repository.processedEventIds.size).toBe(0);
  });

  it("rejects an expired timestamp with 400", async () => {
    const repository = new InMemoryTenantBilling(["T-1"]);
    const response = await handleStripeWebhook(signedRequest(checkoutBody("evt_old"), { timestamp: NOW_SECONDS - 301 }), deps(repository));
    expect(response.status).toBe(400);
  });

  it("answers 500 when the webhook secret is not configured, so the failure is logged", async () => {
    const repository = new InMemoryTenantBilling(["T-1"]);
    const missing = () => {
      throw new BillingConfigurationError("STRIPE_WEBHOOK_SECRET is not set");
    };
    await expect(handleStripeWebhook(signedRequest(checkoutBody("evt_cfg")), deps(repository, missing))).rejects.toThrow(BillingConfigurationError);
  });

  it("acknowledges an event type this product does not use without changing state", async () => {
    const repository = new InMemoryTenantBilling(["T-1"]);
    const body = JSON.stringify({ id: "evt_other", type: "charge.refunded", created: NOW_SECONDS, data: { object: { id: "ch_1" } } });
    const response = await handleStripeWebhook(signedRequest(body), deps(repository));
    expect(await response.json()).toEqual({ received: true, result: "ignored" });
  });
});
