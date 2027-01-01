import { isStripeSubscriptionStatus } from "../../domain/tenantBilling";
import type { StripeBillingGateway, StripePrice, StripeSubscription } from "../../usecases/billing";

const STRIPE_API_BASE = "https://api.stripe.com/v1";
export const STRIPE_API_VERSION = "2026-12-16.endive";

export class StripeApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

type FetchFunction = (input: string, init: RequestInit) => Promise<Response>;
type JsonObject = Record<string, unknown>;

const asObject = (value: unknown): JsonObject => (typeof value === "object" && value !== null && !Array.isArray(value) ? (value as JsonObject) : {});

export class StripeHttpBillingGateway implements StripeBillingGateway {
  constructor(
    private readonly secretKey: () => string,
    private readonly fetchFunction: FetchFunction = (input, init) => fetch(input, init),
  ) {}

  async cancelSubscription(subscriptionId: string): Promise<void> {
    await this.call("DELETE", `/subscriptions/${encodeURIComponent(subscriptionId)}`);
  }

  async retrievePrice(priceId: string): Promise<StripePrice> {
    const price = asObject(await this.call("GET", `/prices/${encodeURIComponent(priceId)}`));
    const recurring = asObject(price.recurring);
    return {
      type: typeof price.type === "string" ? price.type : "",
      interval: typeof recurring.interval === "string" ? recurring.interval : null,
      unitAmount: typeof price.unit_amount === "number" ? price.unit_amount : null,
      currency: typeof price.currency === "string" ? price.currency : "",
    };
  }

  async retrieveSubscription(subscriptionId: string): Promise<StripeSubscription> {
    const subscription = asObject(await this.call("GET", `/subscriptions/${encodeURIComponent(subscriptionId)}`));
    const { id, status, current_period_end: currentPeriodEnd, cancel_at_period_end: cancelAtPeriodEnd } = subscription;
    if (typeof id !== "string" || typeof status !== "string" || !isStripeSubscriptionStatus(status) || typeof cancelAtPeriodEnd !== "boolean")
      throw new StripeApiError(502, "Stripe returned an unexpected subscription");
    return {
      id,
      status,
      currentPeriodEnd: typeof currentPeriodEnd === "number" ? new Date(currentPeriodEnd * 1000).toISOString() : null,
      cancelAtPeriodEnd,
    };
  }

  async createCheckoutSession(input: Parameters<StripeBillingGateway["createCheckoutSession"]>[0]): Promise<{ url: string }> {
    const form = new URLSearchParams({
      mode: "subscription",
      "line_items[0][price]": input.priceId,
      "line_items[0][quantity]": "1",
      "line_items[0][tax_rates][0]": input.taxRateId,
      "allowed_payment_method_types[0]": "card",
      client_reference_id: input.clientReferenceId,
      success_url: input.successUrl,
      cancel_url: input.cancelUrl,
    });
    if (input.customerId !== null) form.set("customer", input.customerId);
    const session = asObject(await this.call("POST", "/checkout/sessions", form));
    if (typeof session.url !== "string") throw new StripeApiError(502, "Stripe did not return a Checkout URL");
    return { url: session.url };
  }

  async createPortalSession(input: { customerId: string; returnUrl: string }): Promise<{ url: string }> {
    const form = new URLSearchParams({ customer: input.customerId, return_url: input.returnUrl });
    const session = asObject(await this.call("POST", "/billing_portal/sessions", form));
    if (typeof session.url !== "string") throw new StripeApiError(502, "Stripe did not return a portal URL");
    return { url: session.url };
  }

  private async call(method: "GET" | "POST" | "DELETE", path: string, form?: URLSearchParams): Promise<unknown> {
    const headers: Record<string, string> = { authorization: `Bearer ${this.secretKey()}`, "stripe-version": STRIPE_API_VERSION };
    if (form !== undefined) headers["content-type"] = "application/x-www-form-urlencoded";
    const response = await this.fetchFunction(`${STRIPE_API_BASE}${path}`, { method, headers, body: form?.toString() });
    const body = asObject(await response.json().catch(() => ({})));
    if (!response.ok) {
      const message = typeof asObject(body.error).message === "string" ? String(asObject(body.error).message) : "Stripe API request failed";
      throw new StripeApiError(response.status, message);
    }
    return body;
  }
}
