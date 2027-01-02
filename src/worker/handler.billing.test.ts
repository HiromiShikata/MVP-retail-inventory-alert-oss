import { createHmac } from "node:crypto";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { StripeHttpBillingGateway } from "../server/adapter/stripe/stripeBillingGateway";
import { MemoryAuthDeps } from "../server/adapter/memory/auth";
import { hashPassword } from "../server/domain/passwordHash";
import type { AuthDeps } from "../server/usecases/ports";
import { loginUser } from "../server/usecases/auth";
import { InMemoryTenantBilling } from "../server/usecases/tenantBillingInMemory";
import { handleRequest } from "./handler";

const SECRET = "whsec_handler_test";
const NOW_SECONDS = 1_800_000_000;
const body = JSON.stringify({ id: "evt_route", type: "checkout.session.completed", created: NOW_SECONDS, data: { object: { mode: "subscription", client_reference_id: "T-1", customer: "cus_1", subscription: "sub_1" } } });
const webhookRequest = () => {
  const signature = createHmac("sha256", SECRET).update(`${NOW_SECONDS}.${body}`).digest("hex");
  return new Request("https://example.test/api/billing/webhook", { method: "POST", headers: { "stripe-signature": `t=${NOW_SECONDS},v1=${signature}` }, body });
};
const context = (repository: InMemoryTenantBilling, saasEnabled: boolean) => ({
  auth: {} as unknown as AuthDeps,
  assets: { fetch: async () => new Response("asset") },
  saasEnabled,
  billing: { repository, now: () => new Date(NOW_SECONDS * 1000), webhookSecret: () => SECRET, priceId: () => "price_monthly", taxRateId: () => "txr_test", stripe: { cancelSubscription: async () => undefined, retrievePrice: async () => ({ type: "recurring", interval: "month", unitAmount: 1980, currency: "jpy" }), createCheckoutSession: async () => ({ url: "https://checkout.stripe.com/c/pay/cs_unused" }), createPortalSession: async () => ({ url: "https://billing.stripe.com/p/unused" }) } },
  now: () => new Date(NOW_SECONDS * 1000),
});

describe("billing webhook route", () => {
  it("is served when the SaaS flag is on", async () => {
    const repository = new InMemoryTenantBilling(["T-1"]);
    const response = await handleRequest(webhookRequest(), context(repository, true));
    expect(response.status).toBe(200);
    expect(repository.states.get("T-1")?.billing?.stripeSubscriptionId).toBe("sub_1");
  });

  it("is not served when the SaaS flag is off, so nothing changes", async () => {
    const repository = new InMemoryTenantBilling(["T-1"]);
    const response = await handleRequest(webhookRequest(), context(repository, false));
    expect(response.status).not.toBe(200);
    expect(repository.processedEventIds.size).toBe(0);
    expect(repository.states.get("T-1")?.billing).toBeNull();
  });
});

const LEAK = "sk_test_LEAKCHECK";
const NOW = new Date(NOW_SECONDS * 1000);
let ownerPasswordHash = "";
const rejectingStripeFetch = async () =>
  new Response(JSON.stringify({ error: { message: `Invalid API Key provided: ${LEAK}` } }), { status: 401, headers: { "content-type": "application/json" } });

describe("billing Stripe failure in the worker handler", () => {
  let output: string[];
  beforeAll(async () => {
    ownerPasswordHash = await hashPassword("secret");
  });
  beforeEach(() => {
    output = [];
    vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
      output.push(args.map(value => (typeof value === "string" ? value : JSON.stringify(value))).join(" "));
    });
    vi.spyOn(console, "log").mockImplementation((...args: unknown[]) => {
      output.push(args.map(value => (typeof value === "string" ? value : JSON.stringify(value))).join(" "));
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("answers 502 with no Stripe text and logs the status code only", async () => {
    const auth = new MemoryAuthDeps();
    auth.addTenant({ id: "T-1", name: "Tenant 1" });
    auth.addRole("owner", "owner", []);
    await auth.users.upsert({ id: "owner-user", displayName: "Owner", passwordHash: ownerPasswordHash, disabled: false, roleId: "owner", tenantId: "T-1" });
    const login = await loginUser(auth, { userId: "owner-user", password: "secret" }, NOW);
    const repository = new InMemoryTenantBilling(["T-1"]);
    const context = {
      auth,
      assets: { fetch: async () => new Response("asset") },
      now: () => NOW,
      saasEnabled: true,
      billing: {
        repository,
        now: () => NOW,
        webhookSecret: () => SECRET,
        priceId: () => "price_monthly",
        taxRateId: () => "txr_test",
        stripe: new StripeHttpBillingGateway(() => "sk_test_UNIT_ONLY", rejectingStripeFetch),
      },
    };
    const request = new Request("https://example.test/api/billing/checkout", { method: "POST", headers: { cookie: `session=${login!.sessionToken}` } });
    const response = await handleRequest(request, context);
    const text = await response.text();
    expect(text).not.toContain("LEAKCHECK");
    expect(response.status).toBe(502);
    const logged = output.join("\n");
    expect(logged).toContain("502");
    expect(logged).not.toContain("LEAKCHECK");
  });
});
