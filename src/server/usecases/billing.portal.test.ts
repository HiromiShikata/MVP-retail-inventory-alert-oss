import { describe, expect, it } from "vitest";
import { ForbiddenError } from "../domain/errors";
import { BillingNotFoundError, type TenantBillingState } from "../domain/tenantBilling";
import { openCustomerPortal, type StripeBillingGateway } from "./billing";
import { InMemoryTenantBilling } from "./tenantBillingInMemory";

const NOW = new Date("2027-01-10T00:00:00.000Z");
const subscribed: TenantBillingState = {
  billing: { stripeCustomerId: "cus_portal", stripeSubscriptionId: "sub_portal", status: "payment_failed", paidPeriodEnd: null, cancelAtPeriodEnd: false, lastEventCreated: 1 },
  contractEndedAt: null,
};
const fakeStripe = () => {
  const portals: { customerId: string; returnUrl: string }[] = [];
  const stripe = {
    cancelSubscription: async () => undefined, retrievePrice: async () => ({ type: "recurring", interval: "month", unitAmount: 1980, currency: "jpy" }),
    createCheckoutSession: async () => ({ url: "https://checkout.stripe.com/unused" }),
    createPortalSession: async (input: { customerId: string; returnUrl: string }) => {
      portals.push(input);
      return { url: "https://billing.stripe.com/p/session_test" };
    },
  } satisfies StripeBillingGateway;
  return { stripe, portals };
};

describe("openCustomerPortal", () => {
  it("opens the portal for the Owner's Stripe customer and returns to the app", async () => {
    const repository = new InMemoryTenantBilling(["T-1"]);
    await repository.saveTransition({ tenantId: "T-1", eventId: "evt_1", expectedLastEventCreated: null, state: subscribed, auditKinds: [], at: NOW.toISOString() });
    const { stripe, portals } = fakeStripe();
    expect(await openCustomerPortal({ repository, now: () => NOW, stripe }, { tenantId: "T-1", roleId: "owner", origin: "https://app.test" })).toEqual({ url: "https://billing.stripe.com/p/session_test" });
    expect(portals).toEqual([{ customerId: "cus_portal", returnUrl: "https://app.test/" }]);
  });

  it("refuses a non-owner", async () => {
    const repository = new InMemoryTenantBilling(["T-1"]);
    const { stripe, portals } = fakeStripe();
    await expect(openCustomerPortal({ repository, now: () => NOW, stripe }, { tenantId: "T-1", roleId: "staff", origin: "https://app.test" })).rejects.toBeInstanceOf(ForbiddenError);
    expect(portals).toHaveLength(0);
  });

  it("refuses a tenant that never subscribed", async () => {
    const repository = new InMemoryTenantBilling(["T-1"]);
    const { stripe } = fakeStripe();
    await expect(openCustomerPortal({ repository, now: () => NOW, stripe }, { tenantId: "T-1", roleId: "owner", origin: "https://app.test" })).rejects.toBeInstanceOf(BillingNotFoundError);
  });
});
