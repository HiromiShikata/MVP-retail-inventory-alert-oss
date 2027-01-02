import { ForbiddenError } from "../../domain/errors";
import { verifyStripeSignature } from "../../domain/stripeWebhookSignature";
import {
  BillingSubscriptionExistsError,
  BillingConfigurationError,
  BillingNotFoundError,
  isTenantUsable,
  UnknownStripeRecordError,
} from "../../domain/tenantBilling";
import { applyStripeBillingEvent, openCustomerPortal, startCheckout, type CheckoutDeps, type StripeBillingGateway } from "../../usecases/billing";
import { D1TenantBilling } from "../d1/tenantBilling";
import { StripeApiError, StripeHttpBillingGateway } from "../stripe/stripeBillingGateway";
import { MalformedStripeEventError, parseStripeBillingEvent } from "../stripe/stripeBillingEvent";

export type BillingHttpDeps = CheckoutDeps & {
  webhookSecret: () => string;
};

export type BillingEnv = {
  DB: D1Database;
  STRIPE_SECRET_KEY?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  STRIPE_PRICE_ID?: string;
  STRIPE_TAX_RATE_ID?: string;
};

const json = (value: unknown, status = 200): Response =>
  new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json;charset=utf-8" } });

export const requiredBillingSecret = (value: string | undefined, name: string): string => {
  if (value === undefined || value === "") throw new BillingConfigurationError(`${name} is not set`);
  return value;
};

export const createBillingHttpDeps = (env: BillingEnv): BillingHttpDeps => ({
  repository: new D1TenantBilling(env.DB),
  now: () => new Date(),
  webhookSecret: () => requiredBillingSecret(env.STRIPE_WEBHOOK_SECRET, "STRIPE_WEBHOOK_SECRET"),
  stripe: new StripeHttpBillingGateway(() => requiredBillingSecret(env.STRIPE_SECRET_KEY, "STRIPE_SECRET_KEY")),
  priceId: () => requiredBillingSecret(env.STRIPE_PRICE_ID, "STRIPE_PRICE_ID"),
  taxRateId: () => requiredBillingSecret(env.STRIPE_TAX_RATE_ID, "STRIPE_TAX_RATE_ID"),
});

const BILLING_UPSTREAM_FAILURE_MESSAGE = "決済サービスとの通信に失敗しました。時間をおいて再度お試しください。";

class BillingUpstreamError extends Error {
  constructor(
    readonly upstreamStatus: number | null,
    readonly errorClass: string,
  ) {
    super("billing upstream failure");
  }
}

const upstreamFailure = (error: unknown): BillingUpstreamError =>
  new BillingUpstreamError(error instanceof StripeApiError ? error.status : null, error instanceof Error ? error.constructor.name : typeof error);

const withUpstreamErrors = (stripe: StripeBillingGateway): StripeBillingGateway => {
  const guard = async <T>(call: () => Promise<T>): Promise<T> => {
    try {
      return await call();
    } catch (error) {
      throw upstreamFailure(error);
    }
  };
  return {
    cancelSubscription: (subscriptionId) => guard(() => stripe.cancelSubscription(subscriptionId)),
    retrievePrice: (priceId) => guard(() => stripe.retrievePrice(priceId)),
    createCheckoutSession: (input) => guard(() => stripe.createCheckoutSession(input)),
    createPortalSession: (input) => guard(() => stripe.createPortalSession(input)),
  };
};

const billingErrorResponse = (error: unknown): Response => {
  if (error instanceof ForbiddenError) return json({ error: "権限がありません" }, 403);
  if (error instanceof BillingSubscriptionExistsError) return json({ error: "すでに契約しています" }, 409);
  if (error instanceof BillingNotFoundError) return json({ error: "契約情報が見つかりません" }, 404);
  if (error instanceof BillingUpstreamError) {
    console.error(JSON.stringify({ level: "error", message: "billing upstream failure", status: 502, upstreamStatus: error.upstreamStatus, errorClass: error.errorClass }));
    return json({ error: BILLING_UPSTREAM_FAILURE_MESSAGE }, 502);
  }
  throw error;
};

export const billingGateResponse = async (tenantId: string, deps: BillingHttpDeps): Promise<Response | null> => {
  const record = await deps.repository.findByTenantId(tenantId);
  if (record === null || isTenantUsable(record.state, deps.now().getTime())) return null;
  return json({ error: "ご利用を停止しています。お支払い状況をご確認ください", code: "billing_suspended" }, 402);
};

export const handleBillingApi = async (
  request: Request,
  access: { tenantId: string; roleId: string },
  deps: BillingHttpDeps,
): Promise<Response | null> => {
  const url = new URL(request.url);
  const guarded = { ...deps, stripe: withUpstreamErrors(deps.stripe) };
  if (url.pathname === "/api/billing/checkout" && request.method === "POST") {
    try {
      return json(await startCheckout(guarded, { tenantId: access.tenantId, roleId: access.roleId, origin: url.origin }));
    } catch (error) {
      return billingErrorResponse(error);
    }
  }
  if (url.pathname === "/api/billing/portal" && request.method === "POST") {
    try {
      return json(await openCustomerPortal(guarded, { tenantId: access.tenantId, roleId: access.roleId, origin: url.origin }));
    } catch (error) {
      return billingErrorResponse(error);
    }
  }
  return null;
};

export const handleStripeWebhook = async (request: Request, deps: BillingHttpDeps): Promise<Response> => {
  const rawBody = await request.text();
  const secret = deps.webhookSecret();
  const valid = await verifyStripeSignature({
    rawBody,
    signatureHeader: request.headers.get("stripe-signature"),
    secret,
    nowSeconds: Math.floor(deps.now().getTime() / 1000),
  });
  if (!valid) return json({ error: "Stripe-Signature が一致しません" }, 400);
  let event: ReturnType<typeof parseStripeBillingEvent>;
  try {
    event = parseStripeBillingEvent(JSON.parse(rawBody));
  } catch (error) {
    if (error instanceof SyntaxError || error instanceof MalformedStripeEventError) return json({ error: "イベントの形式が不正です" }, 400);
    throw error;
  }
  if (event === null) return json({ received: true, result: "ignored" });
  try {
    return json({ received: true, result: await applyStripeBillingEvent(deps, event) });
  } catch (error) {
    if (!(error instanceof UnknownStripeRecordError)) throw error;
    await deps.repository.recordIgnoredEvent(event.eventId, deps.now().toISOString());
    console.warn(JSON.stringify({ level: "warn", message: "ignored billing event for unknown subscription", eventType: event.type }));
    return json({ received: true, result: "ignored" });
  }
};
