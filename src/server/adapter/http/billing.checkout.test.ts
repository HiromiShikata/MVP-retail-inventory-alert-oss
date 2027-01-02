import { describe, expect, it } from "vitest";
import { InMemoryTenantBilling } from "../../usecases/tenantBillingInMemory";
import { handleBillingApi, type BillingHttpDeps } from "./billing";

const deps = (repository: InMemoryTenantBilling, priceId: () => string = () => "price_monthly"): BillingHttpDeps => ({
  taxRateId: () => "txr_test",
  repository,
  now: () => new Date("2027-01-10T00:00:00.000Z"),
  webhookSecret: () => "whsec_unused",
  priceId,
  stripe: {
    cancelSubscription: async () => undefined, retrievePrice: async () => ({ type: "recurring", interval: "month", unitAmount: 1980, currency: "jpy" }),
    createCheckoutSession: async () => ({ url: "https://checkout.stripe.com/c/pay/cs_http" }), createPortalSession: async () => ({ url: "https://billing.stripe.com/p/unused" }),
  },
});
const checkoutRequest = (method = "POST") => new Request("https://app.test/api/billing/checkout", { method });

describe("handleBillingApi checkout route", () => {
  it("answers the Owner with the checkout URL, amount and currency", async () => {
    const response = await handleBillingApi(checkoutRequest(), { tenantId: "T-1", roleId: "owner" }, deps(new InMemoryTenantBilling(["T-1"])));
    expect(response?.status).toBe(200);
    expect(await response?.json()).toEqual({ url: "https://checkout.stripe.com/c/pay/cs_http", amountMinor: 1980, currency: "jpy" });
  });

  it("answers 403 for a non-owner", async () => {
    const response = await handleBillingApi(checkoutRequest(), { tenantId: "T-1", roleId: "staff" }, deps(new InMemoryTenantBilling(["T-1"])));
    expect(response?.status).toBe(403);
  });

  it("answers 404 for a tenant with no record", async () => {
    const response = await handleBillingApi(checkoutRequest(), { tenantId: "T-9", roleId: "owner" }, deps(new InMemoryTenantBilling([])));
    expect(response?.status).toBe(404);
  });

  it("passes other billing paths and methods through", async () => {
    expect(await handleBillingApi(checkoutRequest("GET"), { tenantId: "T-1", roleId: "owner" }, deps(new InMemoryTenantBilling(["T-1"])))).toBeNull();
    expect(await handleBillingApi(new Request("https://app.test/api/tenants"), { tenantId: "T-1", roleId: "owner" }, deps(new InMemoryTenantBilling(["T-1"])))).toBeNull();
  });

  it("lets a missing price setting fail the request", async () => {
    const missing = () => {
      throw new Error("STRIPE_PRICE_ID is not set");
    };
    await expect(handleBillingApi(checkoutRequest(), { tenantId: "T-1", roleId: "owner" }, deps(new InMemoryTenantBilling(["T-1"]), missing))).rejects.toThrow("STRIPE_PRICE_ID is not set");
  });
});

describe("handleBillingApi checkout refuses a second subscription", () => {
  it.each([
    { name: "an active subscription", status: "active" as const, contractEndedAt: null },
    { name: "a payment-failed subscription", status: "payment_failed" as const, contractEndedAt: null },
    { name: "an active row that is marked as ended", status: "active" as const, contractEndedAt: "2027-01-01T00:00:00.000Z" },
  ])("answers 409 for $name and creates no Checkout session", async ({ status, contractEndedAt }) => {
    const repository = new InMemoryTenantBilling(["T-1"]);
    await repository.saveTransition({ tenantId: "T-1", eventId: "evt_existing", expectedLastEventCreated: null, state: { billing: { stripeCustomerId: "cus_1", stripeSubscriptionId: "sub_1", status, paidPeriodEnd: null, cancelAtPeriodEnd: false, lastEventCreated: 1 }, contractEndedAt }, auditKinds: [], at: "2027-01-10T00:00:00.000Z" });
    let sessionsCreated = 0;
    const base = deps(repository);
    const withCountingCheckout = { ...base, stripe: { ...base.stripe, createCheckoutSession: async () => {
      sessionsCreated += 1;
      return { url: "https://checkout.stripe.com/c/pay/cs_should_not_exist" };
    } } };
    const response = await handleBillingApi(checkoutRequest(), { tenantId: "T-1", roleId: "owner" }, withCountingCheckout);
    expect(response?.status).toBe(409);
    expect(sessionsCreated).toBe(0);
  });
});

describe("handleBillingApi portal route", () => {
  const portalRequest = (method = "POST") => new Request("https://app.test/api/billing/portal", { method });
  it("answers the Owner of a subscribed tenant with the portal URL", async () => {
    const repository = new InMemoryTenantBilling(["T-1"]);
    await repository.saveTransition({ tenantId: "T-1", eventId: "evt_p", expectedLastEventCreated: null, state: { billing: { stripeCustomerId: "cus_1", stripeSubscriptionId: "sub_1", status: "active", paidPeriodEnd: null, cancelAtPeriodEnd: false, lastEventCreated: 1 }, contractEndedAt: null }, auditKinds: [], at: "2027-01-10T00:00:00.000Z" });
    const withPortal = { ...deps(repository), stripe: { ...deps(repository).stripe, createPortalSession: async () => ({ url: "https://billing.stripe.com/p/http" }) } };
    const response = await handleBillingApi(portalRequest(), { tenantId: "T-1", roleId: "owner" }, withPortal);
    expect(await response?.json()).toEqual({ url: "https://billing.stripe.com/p/http" });
  });
  it("answers 403 for a non-owner and 404 without a subscription", async () => {
    const repository = new InMemoryTenantBilling(["T-1"]);
    expect((await handleBillingApi(portalRequest(), { tenantId: "T-1", roleId: "staff" }, deps(repository)))?.status).toBe(403);
    expect((await handleBillingApi(portalRequest(), { tenantId: "T-1", roleId: "owner" }, deps(repository)))?.status).toBe(404);
  });
});
