import { describe, expect, it } from "vitest";
import { ConcurrentBillingUpdateError, UnknownStripeRecordError, isTenantUsable, type BillingEvent, type BillingEventBody } from "../domain/tenantBilling";
import { applyStripeBillingEvent } from "./billing";
import type { StripeBillingGateway } from "./billing";
import type { TenantBillingRepository } from "./tenantBillingRepository";
import { InMemoryTenantBilling } from "./tenantBillingInMemory";

const T = 1_800_000_000;
const iso = (seconds: number) => new Date(seconds * 1000).toISOString();
const NOW = new Date(iso(T + 999));
const withEvent = (eventId: string, createdSeconds: number, body: BillingEventBody): BillingEvent => ({ ...body, eventId, createdSeconds });
const checkout = (eventId: string, created: number, subscription = "sub_1") =>
  withEvent(eventId, created, { type: "checkout_completed", tenantId: "T-1", stripeCustomerId: "cus_1", stripeSubscriptionId: subscription });
const paid = (eventId: string, created: number, periodEnd: number, subscription = "sub_1") =>
  withEvent(eventId, created, { type: "invoice_paid", stripeSubscriptionId: subscription, paidPeriodEnd: iso(periodEnd) });
const failed = (eventId: string, created: number) => withEvent(eventId, created, { type: "invoice_payment_failed", stripeSubscriptionId: "sub_1" });
const cancelUpdate = (eventId: string, created: number) =>
  withEvent(eventId, created, { type: "subscription_updated", stripeSubscriptionId: "sub_1", cancelAtPeriodEnd: true, currentPeriodEnd: iso(T + 5000) });
const deleted = (eventId: string, created: number) => withEvent(eventId, created, { type: "subscription_deleted", stripeSubscriptionId: "sub_1", endedAt: iso(T + 5000) });

const setup = () => {
  const repository = new InMemoryTenantBilling(["T-1"]);
  const cancelled: string[] = [];
  const stripe = { cancelSubscription: async (subscriptionId: string) => void cancelled.push(subscriptionId) } as unknown as StripeBillingGateway;
  return { repository, cancelled, deps: { repository, now: () => NOW, stripe } };
};

describe("applyStripeBillingEvent", () => {
  it("runs the full lifecycle: start, pay, fail, resume, cancel at period end, and end", async () => {
    const { repository, deps } = setup();
    const results = [];
    results.push(await applyStripeBillingEvent(deps, checkout("evt_1", T)));
    results.push(await applyStripeBillingEvent(deps, paid("evt_2", T + 1, T + 100)));
    results.push(await applyStripeBillingEvent(deps, failed("evt_3", T + 2)));
    results.push(await applyStripeBillingEvent(deps, paid("evt_4", T + 3, T + 200)));
    results.push(await applyStripeBillingEvent(deps, cancelUpdate("evt_5", T + 4)));
    results.push(await applyStripeBillingEvent(deps, deleted("evt_6", T + 5)));
    expect(results).toEqual(["applied", "applied", "applied", "applied", "applied", "applied"]);
    expect(repository.auditKinds.map(entry => entry.kind)).toEqual(["billing.started", "billing.payment_failed", "billing.resumed", "billing.cancel_scheduled", "billing.ended"]);
    expect(repository.states.get("T-1")?.contractEndedAt).toBe(iso(T + 5000));
  });

  it("a redelivered event is a duplicate and changes nothing", async () => {
    const { repository, deps } = setup();
    await applyStripeBillingEvent(deps, checkout("evt_1", T));
    await applyStripeBillingEvent(deps, failed("evt_2", T + 1));
    const before = repository.states.get("T-1");
    expect(await applyStripeBillingEvent(deps, failed("evt_2", T + 1))).toBe("duplicate");
    expect(repository.states.get("T-1")).toEqual(before);
    expect(repository.auditKinds.filter(entry => entry.kind === "billing.payment_failed")).toHaveLength(1);
  });

  it("an invoice that arrives before its checkout is refused so Stripe retries it, then applies in order", async () => {
    const { repository, deps } = setup();
    await expect(applyStripeBillingEvent(deps, paid("evt_paid", T + 1, T + 100))).rejects.toThrow(UnknownStripeRecordError);
    expect(repository.processedEventIds.has("evt_paid")).toBe(false);
    await applyStripeBillingEvent(deps, checkout("evt_checkout", T));
    expect(await applyStripeBillingEvent(deps, paid("evt_paid", T + 1, T + 100))).toBe("applied");
    expect(repository.states.get("T-1")?.billing?.status).toBe("active");
  });

  it("an old failure delivered after a newer payment does not stop the tenant", async () => {
    const { repository, deps } = setup();
    await applyStripeBillingEvent(deps, checkout("evt_1", T));
    await applyStripeBillingEvent(deps, paid("evt_newer", T + 20, T + 100));
    expect(await applyStripeBillingEvent(deps, failed("evt_older", T + 10))).toBe("stale");
    expect(repository.states.get("T-1")?.billing?.status).toBe("active");
    expect(repository.processedEventIds.has("evt_older")).toBe(true);
  });

  it("a transition computed from a state that changed meanwhile is refused and writes nothing", async () => {
    const { repository, deps } = setup();
    await applyStripeBillingEvent(deps, checkout("evt_1", T));
    const racing: TenantBillingRepository = new Proxy(repository, {
      get(target, property) {
        if (property !== "findBySubscriptionId") return Reflect.get(target, property);
        return async (stripeSubscriptionId: string) => {
          const record = await target.findBySubscriptionId(stripeSubscriptionId);
          await target.saveTransition({
            tenantId: "T-1",
            eventId: "evt_raced",
            expectedLastEventCreated: T,
            state: { billing: { ...record!.state.billing!, lastEventCreated: T + 50 }, contractEndedAt: null },
            auditKinds: [],
            at: NOW.toISOString(),
          });
          return record;
        };
      },
    });
    await expect(applyStripeBillingEvent({ ...deps, repository: racing }, failed("evt_late", T + 2))).rejects.toThrow(ConcurrentBillingUpdateError);
    expect(repository.processedEventIds.has("evt_late")).toBe(false);
    expect(repository.states.get("T-1")?.billing?.status).toBe("active");
  });

  it("an event for a subscription with no record is refused", async () => {
    const { deps } = setup();
    await expect(applyStripeBillingEvent(deps, failed("evt_x", T))).rejects.toThrow(UnknownStripeRecordError);
  });

  it("records a duplicate checkout without cancelling Stripe or changing the live tenant", async () => {
    const { repository, cancelled, deps } = setup();
    await applyStripeBillingEvent(deps, checkout("evt_first", T, "sub_1"));
    expect(await applyStripeBillingEvent(deps, checkout("evt_second", T + 1, "sub_2"))).toBe("duplicate");
    expect(cancelled).toEqual([]);
    expect(repository.states.get("T-1")?.billing?.stripeSubscriptionId).toBe("sub_1");
    expect(repository.auditKinds.map(entry => entry.kind)).toEqual(["billing.started", "billing.duplicate_subscription"]);
    expect(repository.processedEventIds.has("evt_second")).toBe(true);
  });

  it("a checkout after the contract ended starts a new subscription without a duplicate", async () => {
    const { repository, cancelled, deps } = setup();
    await applyStripeBillingEvent(deps, checkout("evt_first", T, "sub_1"));
    await applyStripeBillingEvent(deps, withEvent("evt_end", T + 1, { type: "subscription_deleted", stripeSubscriptionId: "sub_1", endedAt: iso(T + 1) }));
    expect(await applyStripeBillingEvent(deps, checkout("evt_next", T + 2, "sub_3"))).toBe("applied");
    expect(cancelled).toEqual([]);
    expect(repository.states.get("T-1")?.billing?.stripeSubscriptionId).toBe("sub_3");
  });

  it("keeps the tenant usable when same-second events disagree with Stripe's active status", async () => {
    const repository = new InMemoryTenantBilling(["T-1"]);
    const subscriptionReads: string[] = [];
    const fakeStripe = {
      cancelSubscription: async () => undefined,
      retrievePrice: async () => ({ type: "recurring", interval: "month", unitAmount: 1980, currency: "jpy" }),
      retrieveSubscription: async (subscriptionId: string) => {
        subscriptionReads.push(subscriptionId);
        return { id: subscriptionId, status: "active", currentPeriodEnd: iso(T + 5000), cancelAtPeriodEnd: false };
      },
      createCheckoutSession: async () => ({ url: "https://checkout.stripe.com/c/pay/cs_unused" }),
      createPortalSession: async () => ({ url: "https://billing.stripe.com/p/unused" }),
    } as unknown as StripeBillingGateway;
    const depsWithSubscriptionRead = { repository, now: () => NOW, stripe: fakeStripe };
    await applyStripeBillingEvent(depsWithSubscriptionRead, checkout("evt_checkout_same_second", T));
    await applyStripeBillingEvent(depsWithSubscriptionRead, paid("evt_paid_same_second", T + 10, T + 5000));
    await applyStripeBillingEvent(depsWithSubscriptionRead, failed("evt_failed_same_second", T + 10));
    const state = repository.states.get("T-1");
    expect(state?.billing?.status).toBe("active");
    expect(isTenantUsable(state!, NOW.getTime())).toBe(true);
    expect(subscriptionReads).toEqual(["sub_1"]);
  });
});
