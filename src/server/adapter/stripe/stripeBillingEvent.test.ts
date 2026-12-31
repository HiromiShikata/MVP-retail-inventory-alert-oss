import { describe, expect, it } from "vitest";
import { MalformedStripeEventError, parseStripeBillingEvent } from "./stripeBillingEvent";

const T = 1_800_000_000;
const envelope = (type: string, created: number, object: Record<string, unknown>) => ({ id: `evt_${type}`, created, type, data: { object } });

describe("parseStripeBillingEvent", () => {
  it.each([
    {
      name: "subscription checkout completion carries the tenant reference and both Stripe ids",
      raw: envelope("checkout.session.completed", T, { mode: "subscription", client_reference_id: "T-1", customer: "cus_1", subscription: "sub_1" }),
      expected: { eventId: "evt_checkout.session.completed", createdSeconds: T, type: "checkout_completed", tenantId: "T-1", stripeCustomerId: "cus_1", stripeSubscriptionId: "sub_1" },
    },
    {
      name: "a one-time payment checkout is not a subscription event",
      raw: envelope("checkout.session.completed", T, { mode: "payment", client_reference_id: "T-1", customer: "cus_1", subscription: null }),
      expected: null,
    },
    {
      name: "an invoice paid event takes the service period end from the line items, not the invoice's period_end",
      raw: envelope("invoice.paid", T, { subscription: "sub_1", period_end: T + 900, lines: { data: [{ period: { start: T, end: T + 100 } }, { period: { start: T, end: T + 300 } }] } }),
      expected: { eventId: "evt_invoice.paid", createdSeconds: T, type: "invoice_paid", stripeSubscriptionId: "sub_1", paidPeriodEnd: new Date((T + 300) * 1000).toISOString() },
    },
    {
      name: "an invoice paid event without line periods keeps the paid period unknown",
      raw: envelope("invoice.paid", T, { subscription: "sub_1", period_end: T + 900, lines: { data: [] } }),
      expected: { eventId: "evt_invoice.paid", createdSeconds: T, type: "invoice_paid", stripeSubscriptionId: "sub_1", paidPeriodEnd: null },
    },
    {
      name: "an invoice without a subscription is ignored",
      raw: envelope("invoice.paid", T, { subscription: null, period_end: T }),
      expected: null,
    },
    {
      name: "a failed payment names the subscription",
      raw: envelope("invoice.payment_failed", T, { subscription: "sub_1" }),
      expected: { eventId: "evt_invoice.payment_failed", createdSeconds: T, type: "invoice_payment_failed", stripeSubscriptionId: "sub_1" },
    },
    {
      name: "a subscription update reads the cancel flag and the item period end",
      raw: envelope("customer.subscription.updated", T, { id: "sub_1", cancel_at_period_end: true, items: { data: [{ current_period_end: T + 50 }] } }),
      expected: { eventId: "evt_customer.subscription.updated", createdSeconds: T, type: "subscription_updated", stripeSubscriptionId: "sub_1", cancelAtPeriodEnd: true, currentPeriodEnd: new Date((T + 50) * 1000).toISOString() },
    },
    {
      name: "a deleted subscription without ended_at uses the event time as the end",
      raw: envelope("customer.subscription.deleted", T, { id: "sub_1", ended_at: null }),
      expected: { eventId: "evt_customer.subscription.deleted", createdSeconds: T, type: "subscription_deleted", stripeSubscriptionId: "sub_1", endedAt: new Date(T * 1000).toISOString() },
    },
    {
      name: "an event type this product does not use is ignored",
      raw: envelope("charge.refunded", T, { id: "ch_1" }),
      expected: null,
    },
  ])("$name", ({ raw, expected }) => {
    expect(parseStripeBillingEvent(raw)).toEqual(expected);
  });

  it.each([
    { name: "a checkout without a tenant reference", raw: envelope("checkout.session.completed", T, { mode: "subscription", customer: "cus_1", subscription: "sub_1" }) },
    { name: "an event without a created time", raw: { id: "evt_x", type: "invoice.paid", data: { object: {} } } },
    { name: "an update without the cancel flag", raw: envelope("customer.subscription.updated", T, { id: "sub_1", items: { data: [] } }) },
  ])("refuses $name", ({ raw }) => {
    expect(() => parseStripeBillingEvent(raw)).toThrow(MalformedStripeEventError);
  });
});
