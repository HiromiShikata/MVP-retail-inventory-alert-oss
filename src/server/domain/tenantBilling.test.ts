import { describe, expect, it } from "vitest";
import {
  applyBillingEvent,
  isTenantUsable,
  UnknownStripeRecordError,
  type BillingEvent,
  type BillingEventBody,
  type TenantBilling,
  type TenantBillingState,
} from "./tenantBilling";

const CUSTOMER = "cus_TEST";
const SUBSCRIPTION = "sub_TEST";
const T0 = Date.parse("2027-01-01T00:00:00.000Z") / 1000;
const iso = (seconds: number) => new Date(seconds * 1000).toISOString();

const billing = (overrides: Partial<TenantBilling> = {}): TenantBilling => ({
  stripeCustomerId: CUSTOMER,
  stripeSubscriptionId: SUBSCRIPTION,
  status: "active",
  paidPeriodEnd: iso(T0 + 1000),
  cancelAtPeriodEnd: false,
  lastEventCreated: T0,
  ...overrides,
});
const none: TenantBillingState = { billing: null, contractEndedAt: null };
const active: TenantBillingState = { billing: billing(), contractEndedAt: null };

describe("isTenantUsable", () => {
  const nowMs = Date.parse(iso(T0 + 500));
  const cases: { name: string; state: TenantBillingState; usable: boolean }[] = [
    { name: "tenant without a billing row keeps working", state: none, usable: true },
    { name: "active paid subscription", state: active, usable: true },
    { name: "payment failed stops use", state: { billing: billing({ status: "payment_failed" }), contractEndedAt: null }, usable: false },
    { name: "contract ended stops use", state: { billing: billing({ status: "canceled" }), contractEndedAt: iso(T0) }, usable: false },
    { name: "cancel scheduled stays usable before the paid period end", state: { billing: billing({ cancelAtPeriodEnd: true }), contractEndedAt: null }, usable: true },
    {
      name: "cancel scheduled stops after the paid period end",
      state: { billing: billing({ cancelAtPeriodEnd: true, paidPeriodEnd: iso(T0 + 100) }), contractEndedAt: null },
      usable: false,
    },
    { name: "active with no paid period yet is usable", state: { billing: billing({ paidPeriodEnd: null }), contractEndedAt: null }, usable: true },
    { name: "a tenant without a billing row is not stopped even when a contract end is recorded", state: { billing: null, contractEndedAt: iso(T0) }, usable: true },
  ];
  it.each(cases)("$name", ({ state, usable }) => {
    expect(isTenantUsable(state, nowMs)).toBe(usable);
  });
});

const event = (createdSeconds: number, body: BillingEventBody): BillingEvent =>
  ({ ...body, eventId: `evt_${createdSeconds}`, createdSeconds });

describe("applyBillingEvent", () => {
  it("checkout completion starts the subscription and clears any ended contract", () => {
    const result = applyBillingEvent(none, event(T0, { type: "checkout_completed", tenantId: "T-1", stripeCustomerId: CUSTOMER, stripeSubscriptionId: SUBSCRIPTION }));
    expect(result.applied).toBe(true);
    expect(result.state).toEqual({ billing: billing({ paidPeriodEnd: null }), contractEndedAt: null });
    expect(result.auditKinds).toEqual(["billing.started"]);
  });

  it("checkout after an ended contract resumes it", () => {
    const ended: TenantBillingState = { billing: billing({ status: "canceled", lastEventCreated: T0 - 10 }), contractEndedAt: iso(T0 - 5) };
    const result = applyBillingEvent(ended, event(T0, { type: "checkout_completed", tenantId: "T-1", stripeCustomerId: CUSTOMER, stripeSubscriptionId: "sub_NEW" }));
    expect(result.state.contractEndedAt).toBeNull();
    expect(result.state.billing?.stripeSubscriptionId).toBe("sub_NEW");
    expect(result.auditKinds).toEqual(["billing.resumed"]);
  });

  const cases: {
    name: string;
    current: TenantBillingState;
    event: BillingEventBody;
    createdSeconds?: number;
    expectBilling: Partial<TenantBilling> | null;
    expectContractEndedAt: string | null;
    expectAudit: string[];
  }[] = [
    {
      name: "payment failure stops an active subscription and is audited once",
      current: active,
      event: { type: "invoice_payment_failed", stripeSubscriptionId: SUBSCRIPTION },
      createdSeconds: T0 + 1,
      expectBilling: { status: "payment_failed", lastEventCreated: T0 + 1 },
      expectContractEndedAt: null,
      expectAudit: ["billing.payment_failed"],
    },
    {
      name: "a repeated payment failure is not audited again",
      current: { billing: billing({ status: "payment_failed" }), contractEndedAt: null },
      event: { type: "invoice_payment_failed", stripeSubscriptionId: SUBSCRIPTION },
      createdSeconds: T0 + 2,
      expectBilling: { status: "payment_failed", lastEventCreated: T0 + 2 },
      expectContractEndedAt: null,
      expectAudit: [],
    },
    {
      name: "a paid invoice after a payment failure resumes use and clears the contract end",
      current: { billing: billing({ status: "payment_failed" }), contractEndedAt: null },
      event: { type: "invoice_paid", stripeSubscriptionId: SUBSCRIPTION, paidPeriodEnd: iso(T0 + 5000) },
      createdSeconds: T0 + 3,
      expectBilling: { status: "active", paidPeriodEnd: iso(T0 + 5000), lastEventCreated: T0 + 3 },
      expectContractEndedAt: null,
      expectAudit: ["billing.resumed"],
    },
    {
      name: "a routine paid invoice updates the paid period without an audit entry",
      current: active,
      event: { type: "invoice_paid", stripeSubscriptionId: SUBSCRIPTION, paidPeriodEnd: iso(T0 + 9000) },
      createdSeconds: T0 + 4,
      expectBilling: { status: "active", paidPeriodEnd: iso(T0 + 9000) },
      expectContractEndedAt: null,
      expectAudit: [],
    },
    {
      name: "cancellation at period end is recorded and audited when first scheduled",
      current: active,
      event: { type: "subscription_updated", stripeSubscriptionId: SUBSCRIPTION, cancelAtPeriodEnd: true, currentPeriodEnd: iso(T0 + 1000) },
      createdSeconds: T0 + 5,
      expectBilling: { cancelAtPeriodEnd: true, status: "active" },
      expectContractEndedAt: null,
      expectAudit: ["billing.cancel_scheduled"],
    },
    {
      name: "withdrawing a scheduled cancellation clears the flag without an audit entry",
      current: { billing: billing({ cancelAtPeriodEnd: true }), contractEndedAt: null },
      event: { type: "subscription_updated", stripeSubscriptionId: SUBSCRIPTION, cancelAtPeriodEnd: false, currentPeriodEnd: null },
      createdSeconds: T0 + 6,
      expectBilling: { cancelAtPeriodEnd: false, paidPeriodEnd: iso(T0 + 1000) },
      expectContractEndedAt: null,
      expectAudit: [],
    },
    {
      name: "deletion at period end ends the contract and writes the end date",
      current: { billing: billing({ cancelAtPeriodEnd: true }), contractEndedAt: null },
      event: { type: "subscription_deleted", stripeSubscriptionId: SUBSCRIPTION, endedAt: iso(T0 + 1000) },
      createdSeconds: T0 + 7,
      expectBilling: { status: "canceled" },
      expectContractEndedAt: iso(T0 + 1000),
      expectAudit: ["billing.ended"],
    },
    {
      name: "an older event delivered late does not overwrite newer state",
      current: { billing: billing({ status: "payment_failed", lastEventCreated: T0 + 10 }), contractEndedAt: null },
      event: { type: "invoice_paid", stripeSubscriptionId: SUBSCRIPTION, paidPeriodEnd: iso(T0 + 9000) },
      createdSeconds: T0 + 9,
      expectBilling: { status: "payment_failed", lastEventCreated: T0 + 10 },
      expectContractEndedAt: null,
      expectAudit: [],
    },
  ];
  it.each(cases)("$name", ({ current, event: body, createdSeconds, expectBilling, expectContractEndedAt, expectAudit }) => {
    const result = applyBillingEvent(current, event(createdSeconds ?? T0, body));
    expect(result.state.contractEndedAt).toBe(expectContractEndedAt);
    if (expectBilling === null) expect(result.state.billing).toBeNull();
    else expect(result.state.billing).toMatchObject(expectBilling);
    expect(result.auditKinds).toEqual(expectAudit);
  });

  it("a second checkout while a live subscription exists is not applied and is marked for cancellation", () => {
    const result = applyBillingEvent(active, event(T0 + 1, { type: "checkout_completed", tenantId: "T-1", stripeCustomerId: CUSTOMER, stripeSubscriptionId: "sub_OTHER" }));
    expect(result).toEqual({ state: active, auditKinds: ["billing.duplicate_subscription_canceled"], applied: false });
  });

  it("a late second checkout is still treated as a duplicate, even though it is older than the stored state", () => {
    const current: TenantBillingState = { billing: billing({ lastEventCreated: T0 + 10 }), contractEndedAt: null };
    const result = applyBillingEvent(current, event(T0 + 1, { type: "checkout_completed", tenantId: "T-1", stripeCustomerId: CUSTOMER, stripeSubscriptionId: "sub_OTHER" }));
    expect(result).toEqual({ state: current, auditKinds: ["billing.duplicate_subscription_canceled"], applied: false });
  });

  it("a stale event is reported as not applied", () => {
    const current: TenantBillingState = { billing: billing({ lastEventCreated: T0 + 10 }), contractEndedAt: null };
    const result = applyBillingEvent(current, event(T0 + 1, { type: "invoice_payment_failed", stripeSubscriptionId: SUBSCRIPTION }));
    expect(result).toEqual({ state: current, auditKinds: [], applied: false });
  });

  it("an invoice event without a billing row is refused so Stripe retries it", () => {
    expect(() => applyBillingEvent(none, event(T0, { type: "invoice_paid", stripeSubscriptionId: SUBSCRIPTION, paidPeriodEnd: iso(T0) }))).toThrow(UnknownStripeRecordError);
  });
});
