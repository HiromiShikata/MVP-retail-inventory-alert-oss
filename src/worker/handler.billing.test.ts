import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { AuthDeps } from "../server/usecases/ports";
import { InMemoryTenantBilling } from "../server/usecases/tenantBillingInMemory";
import { handleRequest } from "./handler";

const SECRET = "whsec_handler_test";
const NOW_SECONDS = 1_800_000_000;
const body = JSON.stringify({ id: "evt_route", type: "checkout.session.completed", created: NOW_SECONDS, data: { object: { mode: "subscription", client_reference_id: "T-1", customer: "cus_1", subscription: "sub_1" } } });
const webhookRequest = () => {
  const signature = createHmac("sha256", SECRET).update(`${NOW_SECONDS}.${body}`).digest("hex");
  return new Request("https://example.test/api/billing/webhook", { method: "POST", headers: { "stripe-signature": `t=${NOW_SECONDS},v1=${signature}` }, body });
};
const context = (repository: InMemoryTenantBilling, saasEnabled: boolean) => ({
  auth: {} as unknown as AuthDeps,
  assets: { fetch: async () => new Response("asset") },
  saasEnabled,
  billing: { repository, now: () => new Date(NOW_SECONDS * 1000), webhookSecret: () => SECRET, priceId: () => "price_monthly", taxRateId: () => "txr_test", stripe: { cancelSubscription: async () => undefined, retrievePrice: async () => ({ type: "recurring", interval: "month", unitAmount: 1980, currency: "jpy" }), createCheckoutSession: async () => ({ url: "https://checkout.stripe.com/c/pay/cs_unused" }), createPortalSession: async () => ({ url: "https://billing.stripe.com/p/unused" }) } },
  now: () => new Date(NOW_SECONDS * 1000),
});

describe("billing webhook route", () => {
  it("is served when the SaaS flag is on", async () => {
    const repository = new InMemoryTenantBilling(["T-1"]);
    const response = await handleRequest(webhookRequest(), context(repository, true));
    expect(response.status).toBe(200);
    expect(repository.states.get("T-1")?.billing?.stripeSubscriptionId).toBe("sub_1");
  });

  it("is not served when the SaaS flag is off, so nothing changes", async () => {
    const repository = new InMemoryTenantBilling(["T-1"]);
    const response = await handleRequest(webhookRequest(), context(repository, false));
    expect(response.status).not.toBe(200);
    expect(repository.processedEventIds.size).toBe(0);
    expect(repository.states.get("T-1")?.billing).toBeNull();
  });
});
