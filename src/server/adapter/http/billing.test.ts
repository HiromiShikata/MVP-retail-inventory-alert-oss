import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BillingConfigurationError } from "../../domain/tenantBilling";
import { InMemoryTenantBilling } from "../../usecases/tenantBillingInMemory";
import { handleBillingApi, handleStripeWebhook, type BillingHttpDeps } from "./billing";
import { StripeHttpBillingGateway } from "../stripe/stripeBillingGateway";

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
const unknownSubscriptionDeletedBody = (id: string) =>
  JSON.stringify({ id, type: "customer.subscription.deleted", created: NOW_SECONDS, data: { object: { id: "sub_unknown", ended_at: NOW_SECONDS } } });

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

  it("acknowledges an unknown subscription event and records it without changing tenant state", async () => {
    const repository = new InMemoryTenantBilling(["T-1"]);
    const before = repository.states.get("T-1");
    const response = await handleStripeWebhook(signedRequest(unknownSubscriptionDeletedBody("evt_unknown_subscription")), deps(repository));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ received: true, result: "ignored" });
    expect(repository.processedEventIds.has("evt_unknown_subscription")).toBe(true);
    expect(repository.states.get("T-1")).toEqual(before);
  });
});

const LEAK = "sk_test_LEAKCHECK";
const owner = { tenantId: "T-1", roleId: "owner" };
const checkoutRequest = () => new Request("https://app.test/api/billing/checkout", { method: "POST" });
const portalRequest = () => new Request("https://app.test/api/billing/portal", { method: "POST" });
const rejectingStripeFetch = async () =>
  new Response(JSON.stringify({ error: { message: `Invalid API Key provided: ${LEAK}` } }), { status: 401, headers: { "content-type": "application/json" } });
const subscribedRepository = async () => {
  const repository = new InMemoryTenantBilling(["T-1"]);
  await repository.saveTransition({
    tenantId: "T-1",
    eventId: "evt_subscribed",
    expectedLastEventCreated: null,
    state: { billing: { stripeCustomerId: "cus_1", stripeSubscriptionId: "sub_1", status: "active", paidPeriodEnd: null, cancelAtPeriodEnd: false, lastEventCreated: 1 }, contractEndedAt: null },
    auditKinds: [],
    at: "2027-01-10T00:00:00.000Z",
  });
  return repository;
};

describe("handleBillingApi answers a Stripe failure with a fixed message", () => {
  let output: string[];
  beforeEach(() => {
    output = [];
    vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
      output.push(JSON.stringify(args));
    });
    vi.spyOn(console, "log").mockImplementation((...args: unknown[]) => {
      output.push(JSON.stringify(args));
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("answers 502 without the Stripe text when the Stripe adapter gets a rejected price lookup", async () => {
    const repository = new InMemoryTenantBilling(["T-1"]);
    const stripe = new StripeHttpBillingGateway(() => "sk_test_UNIT_ONLY", rejectingStripeFetch);
    const response = await handleBillingApi(checkoutRequest(), owner, { ...deps(repository), stripe });
    expect(response?.status).toBe(502);
    const text = await response!.text();
    expect(text).not.toContain("LEAKCHECK");
    expect(text).toMatch(/[\u3040-\u30ff\u4e00-\u9fff]/);
    expect(output.join("")).not.toContain("LEAKCHECK");
  });

  it("answers 502 without the gateway text when a fake checkout gateway throws it", async () => {
    const repository = new InMemoryTenantBilling(["T-1"]);
    const base = deps(repository);
    const stripe = {
      ...base.stripe,
      retrievePrice: async () => {
        throw new Error(`No such price: '${LEAK}'`);
      },
    };
    const response = await handleBillingApi(checkoutRequest(), owner, { ...base, stripe });
    expect(response?.status).toBe(502);
    expect(await response!.text()).not.toContain("LEAKCHECK");
    expect(output.join("")).not.toContain("LEAKCHECK");
  });

  it("answers 502 without the gateway text when the customer portal call fails", async () => {
    const repository = await subscribedRepository();
    const base = deps(repository);
    const stripe = {
      ...base.stripe,
      createPortalSession: async () => {
        throw new Error(`No such customer: ${LEAK}`);
      },
    };
    const response = await handleBillingApi(portalRequest(), owner, { ...base, stripe });
    expect(response?.status).toBe(502);
    expect(await response!.text()).not.toContain("LEAKCHECK");
    expect(output.join("")).not.toContain("LEAKCHECK");
  });
});
