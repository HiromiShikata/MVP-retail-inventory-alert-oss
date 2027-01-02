import { describe, expect, it } from "vitest";
import { ForbiddenError } from "../domain/errors";
import { BillingSubscriptionExistsError, BillingConfigurationError, BillingNotFoundError, type TenantBillingState } from "../domain/tenantBilling";
import { startCheckout, type CheckoutDeps, type StripeBillingGateway, type StripePrice } from "./billing";
import { InMemoryTenantBilling } from "./tenantBillingInMemory";

const NOW = new Date("2027-01-10T00:00:00.000Z");
const MONTHLY: StripePrice = { type: "recurring", interval: "month", unitAmount: 1980, currency: "jpy" };
const activeState: TenantBillingState = {
  billing: { stripeCustomerId: "cus_old", stripeSubscriptionId: "sub_old", status: "active", paidPeriodEnd: "2027-02-01T00:00:00.000Z", cancelAtPeriodEnd: false, lastEventCreated: 1 },
  contractEndedAt: null,
};

const fakeStripe = (price: StripePrice = MONTHLY) => {
  const sessions: Parameters<StripeBillingGateway["createCheckoutSession"]>[0][] = [];
  const stripe: StripeBillingGateway = {
    cancelSubscription: async () => undefined, retrievePrice: async () => price,
    createCheckoutSession: async input => {
      sessions.push(input);
      return { url: "https://checkout.stripe.com/c/pay/cs_test" };
    },
    createPortalSession: async () => ({ url: "https://billing.stripe.com/p/unused" }),
  };
  return { stripe, sessions };
};

const deps = (repository: InMemoryTenantBilling, stripe: StripeBillingGateway, priceId: () => string = () => "price_monthly"): CheckoutDeps => ({
  repository,
  taxRateId: () => "txr_test",
  now: () => NOW,
  stripe,
  priceId,
});
const owner = { tenantId: "T-1", roleId: "owner", origin: "https://app.test" };

describe("startCheckout", () => {
  it("returns the Checkout URL with the amount and currency read from the Stripe price", async () => {
    const repository = new InMemoryTenantBilling(["T-1"]);
    const { stripe, sessions } = fakeStripe();
    expect(await startCheckout(deps(repository, stripe), owner)).toEqual({ url: "https://checkout.stripe.com/c/pay/cs_test", amountMinor: 1980, currency: "jpy" });
    expect(sessions).toEqual([{ priceId: "price_monthly", taxRateId: "txr_test", customerId: null, clientReferenceId: "T-1", successUrl: "https://app.test/?billing=success", cancelUrl: "https://app.test/?billing=cancel" }]);
  });

  it("reuses the existing Stripe customer after an ended contract", async () => {
    const repository = new InMemoryTenantBilling(["T-1"]);
    await repository.saveTransition({ tenantId: "T-1", eventId: "evt_prev", expectedLastEventCreated: null, state: { billing: { ...activeState.billing!, status: "canceled" }, contractEndedAt: "2027-01-01T00:00:00.000Z" }, auditKinds: [], at: NOW.toISOString() });
    const { stripe, sessions } = fakeStripe();
    await startCheckout(deps(repository, stripe), owner);
    expect(sessions[0].customerId).toBe("cus_old");
  });

  it.each([
    { name: "a non-owner is refused", input: { ...owner, roleId: "staff" }, error: ForbiddenError },
    { name: "a tenant already subscribed and in use is refused", input: owner, error: BillingSubscriptionExistsError, state: activeState },
    { name: "a tenant whose subscription is payment-failed is refused until the card is fixed in the portal", input: owner, error: BillingSubscriptionExistsError, state: { billing: { ...activeState.billing!, status: "payment_failed" as const }, contractEndedAt: null } },
    { name: "a tenant whose cancellation is scheduled is refused until the period ends", input: owner, error: BillingSubscriptionExistsError, state: { billing: { ...activeState.billing!, cancelAtPeriodEnd: true }, contractEndedAt: null } },
  ])("$name", async ({ input, error, state }) => {
    const repository = new InMemoryTenantBilling(["T-1"]);
    if (state) await repository.saveTransition({ tenantId: "T-1", eventId: "evt_active", expectedLastEventCreated: null, state, auditKinds: [], at: NOW.toISOString() });
    const { stripe, sessions } = fakeStripe();
    await expect(startCheckout(deps(repository, stripe), input)).rejects.toBeInstanceOf(error);
    expect(sessions).toHaveLength(0);
  });

  it.each([
    { name: "an active row", status: "active" as const, contractEndedAt: null },
    { name: "a payment-failed row", status: "payment_failed" as const, contractEndedAt: null },
    { name: "an active row that is marked as ended", status: "active" as const, contractEndedAt: "2027-01-01T00:00:00.000Z" },
  ])("refuses a second paid subscription for $name before any Checkout session is created", async ({ status, contractEndedAt }) => {
    const repository = new InMemoryTenantBilling(["T-1"]);
    await repository.saveTransition({ tenantId: "T-1", eventId: "evt_existing", expectedLastEventCreated: null, state: { billing: { ...activeState.billing!, status }, contractEndedAt }, auditKinds: [], at: NOW.toISOString() });
    const { stripe, sessions } = fakeStripe();
    await expect(startCheckout(deps(repository, stripe), owner)).rejects.toBeInstanceOf(BillingSubscriptionExistsError);
    expect(sessions).toHaveLength(0);
  });

  it("refuses a tenant that does not exist", async () => {
    const { stripe } = fakeStripe();
    await expect(startCheckout(deps(new InMemoryTenantBilling([]), stripe), owner)).rejects.toBeInstanceOf(BillingNotFoundError);
  });

  it.each([
    { name: "a one-time price", price: { type: "one_time", interval: null, unitAmount: 1980, currency: "jpy" } },
    { name: "a yearly price", price: { type: "recurring", interval: "year", unitAmount: 19800, currency: "jpy" } },
    { name: "a price without a fixed amount", price: { type: "recurring", interval: "month", unitAmount: null, currency: "jpy" } },
  ])("refuses $name so only a monthly fixed price is sold", async ({ price }) => {
    const repository = new InMemoryTenantBilling(["T-1"]);
    const { stripe, sessions } = fakeStripe(price);
    await expect(startCheckout(deps(repository, stripe), owner)).rejects.toBeInstanceOf(BillingConfigurationError);
    expect(sessions).toHaveLength(0);
  });

  it("fails the request when the price setting is missing", async () => {
    const repository = new InMemoryTenantBilling(["T-1"]);
    const { stripe, sessions } = fakeStripe();
    const missing = () => {
      throw new BillingConfigurationError("STRIPE_PRICE_ID is not set");
    };
    await expect(startCheckout(deps(repository, stripe, missing), owner)).rejects.toThrow("STRIPE_PRICE_ID is not set");
    expect(sessions).toHaveLength(0);
  });
});
