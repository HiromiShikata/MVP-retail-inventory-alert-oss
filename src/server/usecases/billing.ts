import { ForbiddenError } from "../domain/errors";
import {
  applyBillingEvent,
  BillingSubscriptionExistsError,
  BillingConfigurationError,
  BillingNotFoundError,
  UnknownStripeRecordError,
  type BillingEvent,
} from "../domain/tenantBilling";
import type { TenantBillingRepository } from "./tenantBillingRepository";

export type BillingDeps = {
  repository: TenantBillingRepository;
  now: () => Date;
};

export type StripePrice = {
  type: string;
  interval: string | null;
  unitAmount: number | null;
  currency: string;
};

export type StripeSubscription = {
  id: string;
  status: "incomplete" | "incomplete_expired" | "trialing" | "active" | "past_due" | "canceled" | "unpaid" | "paused";
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
};

export interface StripeBillingGateway {
  cancelSubscription(subscriptionId: string): Promise<void>;
  retrievePrice(priceId: string): Promise<StripePrice>;
  retrieveSubscription?: (subscriptionId: string) => Promise<StripeSubscription>;
  createCheckoutSession(input: {
    priceId: string;
    taxRateId: string;
    customerId: string | null;
    clientReferenceId: string;
    successUrl: string;
    cancelUrl: string;
  }): Promise<{ url: string }>;
  createPortalSession(input: { customerId: string; returnUrl: string }): Promise<{ url: string }>;
}

export type CheckoutDeps = BillingDeps & {
  stripe: StripeBillingGateway;
  priceId: () => string;
  taxRateId: () => string;
};

export type CheckoutSession = { url: string; amountMinor: number; currency: string };

export const openCustomerPortal = async (
  deps: BillingDeps & { stripe: StripeBillingGateway },
  input: { tenantId: string; roleId: string; origin: string },
): Promise<{ url: string }> => {
  if (input.roleId !== "owner") throw new ForbiddenError();
  const record = await deps.repository.findByTenantId(input.tenantId);
  if (record === null) throw new BillingNotFoundError("tenant not found");
  if (record.state.billing === null) throw new BillingNotFoundError("no subscription for this tenant");
  return deps.stripe.createPortalSession({ customerId: record.state.billing.stripeCustomerId, returnUrl: `${input.origin}/` });
};

export const startCheckout = async (
  deps: CheckoutDeps,
  input: { tenantId: string; roleId: string; origin: string },
): Promise<CheckoutSession> => {
  if (input.roleId !== "owner") throw new ForbiddenError();
  const priceId = deps.priceId();
  const taxRateId = deps.taxRateId();
  const price = await deps.stripe.retrievePrice(priceId);
  if (price.type !== "recurring" || price.interval !== "month" || price.unitAmount === null || price.currency === "")
    throw new BillingConfigurationError("STRIPE_PRICE_ID must be a fixed-amount monthly recurring price");
  const record = await deps.repository.findByTenantId(input.tenantId);
  if (record === null) throw new BillingNotFoundError("tenant not found");
  if (record.state.billing !== null && (record.state.contractEndedAt === null || record.state.billing.status === "active" || record.state.billing.status === "payment_failed"))
    throw new BillingSubscriptionExistsError();
  const session = await deps.stripe.createCheckoutSession({
    priceId,
    taxRateId,
    customerId: record.state.billing?.stripeCustomerId ?? null,
    clientReferenceId: input.tenantId,
    successUrl: `${input.origin}/?billing=success`,
    cancelUrl: `${input.origin}/?billing=cancel`,
  });
  return { url: session.url, amountMinor: price.unitAmount, currency: price.currency };
};

export type StripeEventResult = "applied" | "stale" | "duplicate" | "ignored";

const tenantBillingStatusOfStripeSubscription = (status: StripeSubscription["status"]): "active" | "payment_failed" | "canceled" | null => {
  switch (status) {
    case "active":
    case "trialing":
      return "active";
    case "past_due":
    case "unpaid":
      return "payment_failed";
    case "canceled":
    case "incomplete_expired":
      return "canceled";
    case "incomplete":
    case "paused":
      return null;
  }
};

export const applyStripeBillingEvent = async (deps: BillingDeps & { stripe: StripeBillingGateway }, event: BillingEvent): Promise<StripeEventResult> => {
  if (await deps.repository.hasProcessedEvent(event.eventId)) return "duplicate";
  const record =
    event.type === "checkout_completed"
      ? await deps.repository.findByTenantId(event.tenantId)
      : await deps.repository.findBySubscriptionId(event.stripeSubscriptionId);
  if (record === null) throw new UnknownStripeRecordError(`no tenant billing record for ${event.type}`);
  let observedStatus: "active" | "payment_failed" | "canceled" | null = null;
  if (event.type !== "checkout_completed" && record.state.billing?.lastEventCreated === event.createdSeconds && deps.stripe.retrieveSubscription !== undefined) {
    const subscription = await deps.stripe.retrieveSubscription(event.stripeSubscriptionId);
    observedStatus = tenantBillingStatusOfStripeSubscription(subscription.status);
  }
  const transition = applyBillingEvent(record.state, event, observedStatus);
  const duplicate = transition.auditKinds.includes("billing.duplicate_subscription");
  await deps.repository.saveTransition({
    tenantId: record.tenantId,
    eventId: event.eventId,
    expectedLastEventCreated: record.state.billing?.lastEventCreated ?? null,
    state: transition.state,
    auditKinds: transition.auditKinds,
    at: deps.now().toISOString(),
  });
  if (transition.applied) return "applied";
  return duplicate ? "duplicate" : "stale";
};
