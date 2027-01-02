import { createHmac } from "node:crypto";
import { env } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { D1TenantBilling } from "../adapter/d1/tenantBilling";
import { billingGateResponse, type BillingHttpDeps } from "../adapter/http/billing";
import { handleRequest } from "../../worker/handler";
import type { AuthDeps } from "../usecases/ports";

const migrations = import.meta.glob("../../../migrations/*.sql", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const database = env.DB;
const SECRET = "whsec_integration_lifecycle";
const TENANT = "T-BILLING-LIFECYCLE";
const SUBSCRIPTION = "sub_LIFECYCLE";
const NOW = 1_800_000_000;
const AT = "2027-01-01T00:00:00.000Z";

const apply = async (sql: string) => {
  const statements = sql.split(";").map(value => value.trim()).filter(Boolean);
  for (const statement of statements) await database.prepare(statement).run();
};

const deps = (): BillingHttpDeps => ({
  repository: new D1TenantBilling(database),
  now: () => new Date(NOW * 1000),
  webhookSecret: () => SECRET,
  priceId: () => "price_monthly",
  taxRateId: () => "txr_test",
  stripe: {
    cancelSubscription: async () => undefined,
    retrievePrice: async () => ({ type: "recurring", interval: "month", unitAmount: 1980, currency: "jpy" }),
    createCheckoutSession: async () => ({ url: "https://checkout.stripe.com/c/pay/cs_unused" }),
    createPortalSession: async () => ({ url: "https://billing.stripe.com/p/unused" }),
  },
});

const context = (saasEnabled: boolean) => ({
  auth: {} as unknown as AuthDeps,
  assets: { fetch: async () => new Response("asset") },
  saasEnabled,
  billing: deps(),
  now: () => new Date(NOW * 1000),
});

const postWebhook = (id: string, created: number, type: string, object: Record<string, unknown>, saasEnabled = true) => {
  const body = JSON.stringify({ id, created, type, data: { object } });
  const signature = createHmac("sha256", SECRET).update(`${NOW}.${body}`).digest("hex");
  const request = new Request("https://example.test/api/billing/webhook", {
    method: "POST",
    headers: { "stripe-signature": `t=${NOW},v1=${signature}` },
    body,
  });
  return handleRequest(request, context(saasEnabled));
};

const gateStatus = async () => (await billingGateResponse(TENANT, deps()))?.status ?? null;

describe("billing webhook lifecycle through the worker with D1", () => {
  beforeAll(async () => {
    for (const path of Object.keys(migrations).sort()) if (!path.includes("_seed")) await apply(migrations[path]);
    await database.prepare("INSERT INTO tenants (id,name,created_at) VALUES (?,'Lifecycle',?)").bind(TENANT, AT).run();
  }, 300000);

  it("keeps the tenant usable after checkout, stops it after a payment failure, restores it on payment, and stops it at period end", async () => {
    const checkout = await postWebhook("evt_life_checkout", NOW - 3, "checkout.session.completed", {
      mode: "subscription",
      client_reference_id: TENANT,
      customer: "cus_lifecycle",
      subscription: SUBSCRIPTION,
    });
    expect(checkout.status).toBe(200);
    expect(await checkout.json()).toEqual({ received: true, result: "applied" });
    expect(await gateStatus()).toBeNull();

    const paymentFailed = await postWebhook("evt_life_payment_failed", NOW - 2, "invoice.payment_failed", { subscription: SUBSCRIPTION });
    expect(await paymentFailed.json()).toEqual({ received: true, result: "applied" });
    expect(await gateStatus()).toBe(402);

    const invoicePaid = await postWebhook("evt_life_invoice_paid", NOW - 1, "invoice.paid", {
      subscription: SUBSCRIPTION,
      lines: { data: [{ period: { end: NOW + 86_400 } }] },
    });
    expect(await invoicePaid.json()).toEqual({ received: true, result: "applied" });
    expect(await gateStatus()).toBeNull();

    const periodEnd = await postWebhook("evt_life_period_end", NOW, "customer.subscription.updated", {
      id: SUBSCRIPTION,
      cancel_at_period_end: true,
      items: { data: [{ current_period_end: NOW - 1 }] },
    });
    expect(await periodEnd.json()).toEqual({ received: true, result: "applied" });
    expect(await gateStatus()).toBe(402);
  });

  it("does not serve the webhook and records nothing when the SaaS flag is off", async () => {
    const response = await postWebhook(
      "evt_life_off",
      NOW,
      "checkout.session.completed",
      { mode: "subscription", client_reference_id: TENANT, customer: "cus_lifecycle_off", subscription: "sub_LIFECYCLE_OFF" },
      false,
    );
    expect(response.status).not.toBe(200);
    expect(await database.prepare("SELECT event_id FROM stripe_processed_events WHERE event_id = ?").bind("evt_life_off").first()).toBeNull();
    expect((await database.prepare("SELECT stripe_subscription_id AS id FROM tenant_billing WHERE tenant_id = ?").bind(TENANT).first<{ id: string }>())?.id).toBe(SUBSCRIPTION);
  });
});
