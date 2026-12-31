import type { BillingEvent } from "../../domain/tenantBilling";

export class MalformedStripeEventError extends Error {}

type JsonObject = Record<string, unknown>;

const asObject = (value: unknown, name: string): JsonObject => {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new MalformedStripeEventError(`${name} is not an object`);
  return value as JsonObject;
};
const asString = (value: unknown, name: string): string => {
  if (typeof value !== "string" || value === "") throw new MalformedStripeEventError(`${name} is missing`);
  return value;
};
const asSeconds = (value: unknown, name: string): number => {
  if (typeof value !== "number" || !Number.isInteger(value)) throw new MalformedStripeEventError(`${name} is missing`);
  return value;
};
const isoFromSeconds = (seconds: number): string => new Date(seconds * 1000).toISOString();

export const parseStripeBillingEvent = (raw: unknown): BillingEvent | null => {
  const event = asObject(raw, "event");
  const eventId = asString(event.id, "event.id");
  const createdSeconds = asSeconds(event.created, "event.created");
  const type = asString(event.type, "event.type");
  const object = asObject(asObject(event.data, "event.data").object, "event.data.object");
  switch (type) {
    case "checkout.session.completed": {
      if (object.mode !== "subscription") return null;
      return {
        eventId,
        createdSeconds,
        type: "checkout_completed",
        tenantId: asString(object.client_reference_id, "client_reference_id"),
        stripeCustomerId: asString(object.customer, "customer"),
        stripeSubscriptionId: asString(object.subscription, "subscription"),
      };
    }
    case "invoice.paid": {
      if (typeof object.subscription !== "string") return null;
      const lines = asObject(object.lines, "lines").data;
      const lineEnds = Array.isArray(lines)
        ? lines.map(line => asObject(asObject(line, "line").period, "period").end).filter((end): end is number => typeof end === "number")
        : [];
      return {
        eventId,
        createdSeconds,
        type: "invoice_paid",
        stripeSubscriptionId: object.subscription,
        paidPeriodEnd: lineEnds.length > 0 ? isoFromSeconds(Math.max(...lineEnds)) : null,
      };
    }
    case "invoice.payment_failed": {
      if (typeof object.subscription !== "string") return null;
      return { eventId, createdSeconds, type: "invoice_payment_failed", stripeSubscriptionId: object.subscription };
    }
    case "customer.subscription.updated": {
      const items = asObject(object.items, "items");
      const firstItem = Array.isArray(items.data) ? asObject(items.data[0], "items.data[0]") : {};
      const currentPeriodEnd = typeof firstItem.current_period_end === "number" ? isoFromSeconds(firstItem.current_period_end) : null;
      if (typeof object.cancel_at_period_end !== "boolean") throw new MalformedStripeEventError("cancel_at_period_end is missing");
      return {
        eventId,
        createdSeconds,
        type: "subscription_updated",
        stripeSubscriptionId: asString(object.id, "subscription id"),
        cancelAtPeriodEnd: object.cancel_at_period_end,
        currentPeriodEnd,
      };
    }
    case "customer.subscription.deleted": {
      const endedSeconds = typeof object.ended_at === "number" ? object.ended_at : createdSeconds;
      return {
        eventId,
        createdSeconds,
        type: "subscription_deleted",
        stripeSubscriptionId: asString(object.id, "subscription id"),
        endedAt: isoFromSeconds(endedSeconds),
      };
    }
    default:
      return null;
  }
};
