export const TENANT_BILLING_STATUSES = ["active", "payment_failed", "canceled"] as const;
export type TenantBillingStatus = (typeof TENANT_BILLING_STATUSES)[number];

export type TenantBilling = {
  stripeCustomerId: string;
  stripeSubscriptionId: string;
  status: TenantBillingStatus;
  paidPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  lastEventCreated: number;
};

export type TenantBillingState = {
  billing: TenantBilling | null;
  contractEndedAt: string | null;
};

export const isTenantUsable = (state: TenantBillingState, nowMs: number): boolean => {
  if (state.billing === null) return true;
  if (state.contractEndedAt !== null) return false;
  if (state.billing.status !== "active") return false;
  const { cancelAtPeriodEnd, paidPeriodEnd } = state.billing;
  return !(cancelAtPeriodEnd && paidPeriodEnd !== null && nowMs >= Date.parse(paidPeriodEnd));
};

export type BillingEventBody =
  | { type: "checkout_completed"; tenantId: string; stripeCustomerId: string; stripeSubscriptionId: string }
  | { type: "invoice_paid"; stripeSubscriptionId: string; paidPeriodEnd: string | null }
  | { type: "invoice_payment_failed"; stripeSubscriptionId: string }
  | { type: "subscription_updated"; stripeSubscriptionId: string; cancelAtPeriodEnd: boolean; currentPeriodEnd: string | null }
  | { type: "subscription_deleted"; stripeSubscriptionId: string; endedAt: string };

export type BillingEvent = BillingEventBody & { eventId: string; createdSeconds: number };

export const BILLING_AUDIT_KINDS = [
  "billing.started",
  "billing.resumed",
  "billing.payment_failed",
  "billing.cancel_scheduled",
  "billing.ended",
  "billing.duplicate_subscription",
] as const;
export type BillingAuditKind = (typeof BILLING_AUDIT_KINDS)[number];

export type BillingTransition = {
  state: TenantBillingState;
  auditKinds: BillingAuditKind[];
  applied: boolean;
};

export class BillingConfigurationError extends Error {}
export class BillingNotFoundError extends Error {}
export class BillingSubscriptionExistsError extends Error {}
export class ConcurrentBillingUpdateError extends Error {}
export class UnknownStripeRecordError extends Error {}

export const STRIPE_SUBSCRIPTION_STATUSES = [
  "incomplete",
  "incomplete_expired",
  "trialing",
  "active",
  "past_due",
  "canceled",
  "unpaid",
  "paused",
] as const;
export type StripeSubscriptionStatus = (typeof STRIPE_SUBSCRIPTION_STATUSES)[number];

export const isStripeSubscriptionStatus = (value: string): value is StripeSubscriptionStatus =>
  (STRIPE_SUBSCRIPTION_STATUSES as readonly string[]).includes(value);

const unchanged = (state: TenantBillingState): BillingTransition => ({ state, auditKinds: [], applied: false });

export const applyBillingEvent = (current: TenantBillingState, event: BillingEvent, observedStatus: TenantBillingStatus | null = null): BillingTransition => {
  if (event.type === "checkout_completed" && current.billing !== null && current.contractEndedAt === null && current.billing.stripeSubscriptionId !== event.stripeSubscriptionId) {
    return { state: current, auditKinds: ["billing.duplicate_subscription"], applied: false };
  }
  const lastEventCreated = current.billing?.lastEventCreated ?? 0;
  if (event.createdSeconds < lastEventCreated) return unchanged(current);
  switch (event.type) {
    case "checkout_completed": {
      const billing: TenantBilling = {
        stripeCustomerId: event.stripeCustomerId,
        stripeSubscriptionId: event.stripeSubscriptionId,
        status: observedStatus ?? "active",
        paidPeriodEnd: null,
        cancelAtPeriodEnd: false,
        lastEventCreated: event.createdSeconds,
      };
      return {
        state: { billing, contractEndedAt: null },
        auditKinds: [current.billing === null ? "billing.started" : "billing.resumed"],
        applied: true,
      };
    }
    case "invoice_paid": {
      if (current.billing === null) throw new UnknownStripeRecordError("billing row missing for invoice.paid");
      const wasInactive = current.billing.status !== "active" || current.contractEndedAt !== null;
      return {
        state: {
          billing: {
            ...current.billing,
            status: observedStatus ?? "active",
            paidPeriodEnd: event.paidPeriodEnd ?? current.billing.paidPeriodEnd,
            lastEventCreated: event.createdSeconds,
          },
          contractEndedAt: null,
        },
        auditKinds: wasInactive ? ["billing.resumed"] : [],
        applied: true,
      };
    }
    case "invoice_payment_failed": {
      if (current.billing === null) throw new UnknownStripeRecordError("billing row missing for invoice.payment_failed");
      const wasActive = current.billing.status === "active";
      return {
        state: {
          billing: { ...current.billing, status: observedStatus ?? "payment_failed", lastEventCreated: event.createdSeconds },
          contractEndedAt: current.contractEndedAt,
        },
        auditKinds: wasActive ? ["billing.payment_failed"] : [],
        applied: true,
      };
    }
    case "subscription_updated": {
      if (current.billing === null) throw new UnknownStripeRecordError("billing row missing for subscription.updated");
      const wasScheduled = current.billing.cancelAtPeriodEnd;
      return {
        state: {
          billing: {
            ...current.billing,
            status: observedStatus ?? current.billing.status,
            cancelAtPeriodEnd: event.cancelAtPeriodEnd,
            paidPeriodEnd: event.currentPeriodEnd ?? current.billing.paidPeriodEnd,
            lastEventCreated: event.createdSeconds,
          },
          contractEndedAt: current.contractEndedAt,
        },
        auditKinds: !wasScheduled && event.cancelAtPeriodEnd ? ["billing.cancel_scheduled"] : [],
        applied: true,
      };
    }
    case "subscription_deleted": {
      if (current.billing === null) throw new UnknownStripeRecordError("billing row missing for subscription.deleted");
      return {
        state: {
          billing: { ...current.billing, status: observedStatus ?? "canceled", lastEventCreated: event.createdSeconds },
          contractEndedAt: event.endedAt,
        },
        auditKinds: current.contractEndedAt === null ? ["billing.ended"] : [],
        applied: true,
      };
    }
  }
};
