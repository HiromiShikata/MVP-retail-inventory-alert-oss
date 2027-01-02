/** @vitest-environment node */
import { createHmac } from "node:crypto";
import { beforeAll, describe, expect, it } from "vitest";
import { MemoryDeps } from "../server/adapter/memory";
import { MemoryAuthDeps } from "../server/adapter/memory/auth";
import { hashPassword } from "../server/domain/passwordHash";
import { loginUser } from "../server/usecases/auth";
import { InMemoryTenantBilling } from "../server/usecases/tenantBillingInMemory";
import { handleRequest } from "./handler";

const SECRET = "whsec_golden";
const NOW_SECONDS = 1_800_000_000;
const MONTH = 2_592_000;
const request = (path: string, init?: RequestInit) => new Request(`https://test.local${path}`, init);
const signedWebhook = (event: unknown) => {
  const body = JSON.stringify(event);
  const signature = createHmac("sha256", SECRET).update(`${NOW_SECONDS}.${body}`).digest("hex");
  return request("/api/billing/webhook", { method: "POST", headers: { "stripe-signature": `t=${NOW_SECONDS},v1=${signature}` }, body });
};
const stripeEvent = (id: string, created: number, type: string, object: Record<string, unknown>) => ({ id, created, type, data: { object } });

let ownerPasswordHash = "";

const setup = async (saasEnabled: boolean) => {
  const auth = new MemoryAuthDeps();
  auth.addTenant({ id: "T-A", name: "Tenant A" });
  auth.addRole("owner", "owner", []);
  await auth.users.upsert({ id: "owner-user", displayName: "オーナー", passwordHash: ownerPasswordHash, disabled: false, roleId: "owner", tenantId: "T-A" });
  const login = await loginUser(auth, { userId: "owner-user", password: "secret" }, new Date(NOW_SECONDS * 1000));
  const repository = new InMemoryTenantBilling(["T-A"]);
  const context = {
    auth,
    depsForTenant: () => new MemoryDeps("T-A"),
    assets: { fetch: async () => new Response("asset") },
    now: () => new Date(NOW_SECONDS * 1000),
    saasEnabled,
    billing: {
      repository,
      now: () => new Date(NOW_SECONDS * 1000),
      webhookSecret: () => SECRET,
      priceId: () => "price_monthly", taxRateId: () => "txr_test",
      stripe: {
        cancelSubscription: async () => undefined,
        retrievePrice: async () => ({ type: "recurring", interval: "month", unitAmount: 1980, currency: "jpy" }),
        createCheckoutSession: async () => ({ url: "https://checkout.stripe.com/unused" }),
        createPortalSession: async () => ({ url: "https://billing.stripe.com/p/unused" }),
      },
    },
  };
  const cookie = `session=${login!.sessionToken}`;
  const businessStatus = async () => (await handleRequest(request("/api/products", { headers: { cookie } }), context)).status;
  return { context, repository, businessStatus };
};

describe("billing golden path through the worker handler", () => {
  beforeAll(async () => {
    ownerPasswordHash = await hashPassword("secret");
  });

  it.each([
    { saasEnabled: true, label: "ON" },
    { saasEnabled: false, label: "OFF" },
  ])("with SAAS_ENABLED $label the subscription starts, stops, resumes and ends as the Owner sees it", async ({ saasEnabled }) => {
    const { context, repository, businessStatus } = await setup(saasEnabled);
    const start = NOW_SECONDS - 100;
    const webhook = await handleRequest(signedWebhook(stripeEvent("evt_checkout", start, "checkout.session.completed", { mode: "subscription", client_reference_id: "T-A", customer: "cus_g", subscription: "sub_g" })), context);
    if (!saasEnabled) {
      expect(webhook.status).not.toBe(200);
      expect(repository.states.get("T-A")?.billing).toBeNull();
      expect(await businessStatus()).not.toBe(402);
      return;
    }
    expect(await webhook.json()).toEqual({ received: true, result: "applied" });
    expect(await businessStatus()).not.toBe(402);

    await handleRequest(signedWebhook(stripeEvent("evt_failed", start + 1, "invoice.payment_failed", { subscription: "sub_g" })), context);
    expect(await businessStatus()).toBe(402);

    await handleRequest(signedWebhook(stripeEvent("evt_paid", start + 2, "invoice.paid", { subscription: "sub_g", lines: { data: [{ period: { end: NOW_SECONDS + MONTH } }] } })), context);
    expect(await businessStatus()).not.toBe(402);

    await handleRequest(signedWebhook(stripeEvent("evt_deleted", start + 3, "customer.subscription.deleted", { id: "sub_g", ended_at: NOW_SECONDS + MONTH })), context);
    expect(await businessStatus()).toBe(402);
    expect(repository.states.get("T-A")?.contractEndedAt).toBe(new Date((NOW_SECONDS + MONTH) * 1000).toISOString());
  });
});
