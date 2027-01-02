import { describe, expect, it } from "vitest";
import { StripeApiError, StripeHttpBillingGateway, STRIPE_API_VERSION } from "./stripeBillingGateway";

const KEY = "sk_test_UNIT_ONLY";
type Captured = { url: string; method: string; headers: Record<string, string>; body: string | undefined };
const fakeFetch = (responses: { status: number; body: unknown }[], captured: Captured[]) => async (input: string, init: RequestInit) => {
  captured.push({ url: input, method: init.method ?? "", headers: init.headers as Record<string, string>, body: init.body as string | undefined });
  const next = responses.shift();
  if (next === undefined) throw new Error("unexpected request");
  return new Response(typeof next.body === "string" ? next.body : JSON.stringify(next.body), { status: next.status });
};

describe("StripeHttpBillingGateway", () => {
  it("reads a price from the price endpoint with the secret key and the pinned API version", async () => {
    const captured: Captured[] = [];
    const gateway = new StripeHttpBillingGateway(() => KEY, fakeFetch([{ status: 200, body: { type: "recurring", unit_amount: 1980, currency: "jpy", recurring: { interval: "month" } } }], captured));
    expect(await gateway.retrievePrice("price_1")).toEqual({ type: "recurring", interval: "month", unitAmount: 1980, currency: "jpy" });
    expect(captured[0]).toMatchObject({ url: "https://api.stripe.com/v1/prices/price_1", method: "GET", body: undefined });
    expect(captured[0].headers.authorization).toBe(`Bearer ${KEY}`);
    expect(captured[0].headers["stripe-version"]).toBe(STRIPE_API_VERSION);
  });

  it("creates a subscription-mode Checkout session restricted to cards", async () => {
    const captured: Captured[] = [];
    const gateway = new StripeHttpBillingGateway(() => KEY, fakeFetch([{ status: 200, body: { id: "cs_1", url: "https://checkout.stripe.com/c/pay/cs_1" } }], captured));
    const result = await gateway.createCheckoutSession({ priceId: "price_1", taxRateId: "txr_1", customerId: "cus_1", clientReferenceId: "T-1", successUrl: "https://app.test/?billing=success", cancelUrl: "https://app.test/?billing=cancel" });
    expect(result).toEqual({ url: "https://checkout.stripe.com/c/pay/cs_1" });
    const form = new URLSearchParams(captured[0].body);
    expect(captured[0].url).toBe("https://api.stripe.com/v1/checkout/sessions");
    expect(captured[0].method).toBe("POST");
    expect(captured[0].headers["content-type"]).toBe("application/x-www-form-urlencoded");
    expect(Object.fromEntries(form)).toEqual({
      mode: "subscription",
      "line_items[0][price]": "price_1",
      "line_items[0][quantity]": "1",
      "line_items[0][tax_rates][0]": "txr_1",
      "allowed_payment_method_types[0]": "card",
      client_reference_id: "T-1",
      success_url: "https://app.test/?billing=success",
      cancel_url: "https://app.test/?billing=cancel",
      customer: "cus_1",
    });
  });

  it("omits the customer field for a first-time customer", async () => {
    const captured: Captured[] = [];
    const gateway = new StripeHttpBillingGateway(() => KEY, fakeFetch([{ status: 200, body: { url: "https://checkout.stripe.com/c/pay/cs_2" } }], captured));
    await gateway.createCheckoutSession({ priceId: "price_1", taxRateId: "txr_1", customerId: null, clientReferenceId: "T-1", successUrl: "https://app.test/a", cancelUrl: "https://app.test/b" });
    expect(new URLSearchParams(captured[0].body).has("customer")).toBe(false);
  });

  it("maps a Stripe error to StripeApiError without echoing the key", async () => {
    const captured: Captured[] = [];
    const gateway = new StripeHttpBillingGateway(() => KEY, fakeFetch([{ status: 401, body: { error: { message: "Invalid API Key provided" } } }], captured));
    const error = await gateway.retrievePrice("price_1").catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(StripeApiError);
    expect(error).toMatchObject({ status: 401, message: "Invalid API Key provided" });
    expect(String((error as Error).message)).not.toContain(KEY);
  });

  it("maps a non-JSON error body to a generic StripeApiError", async () => {
    const captured: Captured[] = [];
    const gateway = new StripeHttpBillingGateway(() => KEY, fakeFetch([{ status: 502, body: "<html>bad gateway</html>" }], captured));
    await expect(gateway.retrievePrice("price_1")).rejects.toMatchObject({ status: 502, message: "Stripe API request failed" });
  });

  it("reads the secret key at call time, so a missing key fails the request", async () => {
    const gateway = new StripeHttpBillingGateway(() => {
      throw new Error("STRIPE_SECRET_KEY is not set");
    }, fakeFetch([], []));
    await expect(gateway.retrievePrice("price_1")).rejects.toThrow("STRIPE_SECRET_KEY is not set");
  });
});

describe("StripeHttpBillingGateway portal session", () => {
  it("creates a billing portal session for the customer with a return URL", async () => {
    const captured: Captured[] = [];
    const gateway = new StripeHttpBillingGateway(() => KEY, fakeFetch([{ status: 200, body: { id: "bps_1", url: "https://billing.stripe.com/p/session_1" } }], captured));
    expect(await gateway.createPortalSession({ customerId: "cus_1", returnUrl: "https://app.test/" })).toEqual({ url: "https://billing.stripe.com/p/session_1" });
    expect(captured[0].url).toBe("https://api.stripe.com/v1/billing_portal/sessions");
    expect(Object.fromEntries(new URLSearchParams(captured[0].body))).toEqual({ customer: "cus_1", return_url: "https://app.test/" });
  });
});

describe("StripeHttpBillingGateway cancellation", () => {
  it("cancels the subscription immediately with DELETE and no proration or final invoice", async () => {
    const captured: Captured[] = [];
    const gateway = new StripeHttpBillingGateway(() => KEY, fakeFetch([{ status: 200, body: { id: "sub_9", status: "canceled" } }], captured));
    await gateway.cancelSubscription("sub_9");
    expect(captured[0]).toMatchObject({ url: "https://api.stripe.com/v1/subscriptions/sub_9", method: "DELETE", body: undefined });
  });
});

describe("StripeHttpBillingGateway subscription retrieval", () => {
  const documentedStatuses = ["incomplete", "incomplete_expired", "trialing", "active", "past_due", "canceled", "unpaid", "paused"] as const;

  it.each(documentedStatuses)("reads the documented %s subscription status with GET and maps the period end to ISO", async (status) => {
    const captured: Captured[] = [];
    const gateway = new StripeHttpBillingGateway(
      () => KEY,
      fakeFetch([{ status: 200, body: { id: "sub_1", status, current_period_end: 1_800_000_000, cancel_at_period_end: true } }], captured),
    );
    const subscription = await (gateway as StripeHttpBillingGateway & { retrieveSubscription: (id: string) => Promise<unknown> }).retrieveSubscription("sub_1");
    expect(subscription).toEqual({ id: "sub_1", status, currentPeriodEnd: "2027-01-15T08:00:00.000Z", cancelAtPeriodEnd: true });
    expect(captured[0]).toMatchObject({ url: "https://api.stripe.com/v1/subscriptions/sub_1", method: "GET", body: undefined });
    expect(captured[0].headers.authorization).toBe(`Bearer ${KEY}`);
  });

  it("rejects an undocumented subscription status with 502", async () => {
    const captured: Captured[] = [];
    const gateway = new StripeHttpBillingGateway(
      () => KEY,
      fakeFetch([{ status: 200, body: { id: "sub_1", status: "mystery", current_period_end: 1_800_000_000, cancel_at_period_end: false } }], captured),
    );
    await expect((gateway as StripeHttpBillingGateway & { retrieveSubscription: (id: string) => Promise<unknown> }).retrieveSubscription("sub_1")).rejects.toMatchObject({ status: 502 });
  });
});
