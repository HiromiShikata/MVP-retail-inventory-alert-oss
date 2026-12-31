/** @vitest-environment node */
import { beforeAll, describe, expect, it, vi } from "vitest";
import { MemoryAuthDeps } from "../server/adapter/memory/auth";
import { hashPassword } from "../server/domain/passwordHash";
import type { TenantBillingState } from "../server/domain/tenantBilling";
import { loginUser } from "../server/usecases/auth";
import type { TenantDataExportPort } from "../server/usecases/tenantDataExport";
import { InMemoryTenantBilling } from "../server/usecases/tenantBillingInMemory";
import { handleRequest } from "./handler";

const NOW = "2026-12-28T00:00:00.000Z";
const request = (path: string, init?: RequestInit) => new Request(`https://test.local${path}`, init);
const billingRecord = (status: "active" | "payment_failed", contractEndedAt: string | null = null): TenantBillingState => ({
  billing: { stripeCustomerId: "cus_gate", stripeSubscriptionId: "sub_gate", status, paidPeriodEnd: null, cancelAtPeriodEnd: false, lastEventCreated: 1 },
  contractEndedAt,
});
let staffPasswordHash = "";

const makeContext = async (roleId: string, state: TenantBillingState | null, saasEnabled = true) => {
  const auth = new MemoryAuthDeps();
  auth.addTenant({ id: "T-A", name: "Tenant A" });
  auth.addRole(roleId, roleId, []);
  await auth.users.upsert({ id: "staff", displayName: "担当者", passwordHash: staffPasswordHash, disabled: false, roleId, tenantId: "T-A" });
  const repository = new InMemoryTenantBilling(["T-A"]);
  if (state) await repository.saveTransition({ tenantId: "T-A", eventId: "evt_gate", expectedLastEventCreated: null, state, auditKinds: [], at: NOW });
  const login = await loginUser(auth, { userId: "staff", password: "secret" }, new Date(NOW));
  const exportPort: TenantDataExportPort = { findTenant: vi.fn(async () => ({ id: "T-A", dataDeletedAt: null })), exportTenantRows: vi.fn(async () => ({ stores: [] })) };
  const context = {
    auth,
    assets: { fetch: async () => new Response("asset") },
    now: () => new Date(NOW),
    saasEnabled,
    tenantDataExport: exportPort,
    billing: {
      repository,
      now: () => new Date(NOW),
      webhookSecret: () => "whsec_unused",
      priceId: () => "price_monthly", taxRateId: () => "txr_test",
      stripe: {
        cancelSubscription: async () => undefined, retrievePrice: async () => ({ type: "recurring", interval: "month", unitAmount: 1980, currency: "jpy" }),
        createCheckoutSession: async () => ({ url: "https://checkout.stripe.com/unused" }),
        createPortalSession: async () => ({ url: "https://billing.stripe.com/p/gate" }),
      },
    },
  };
  return { context, cookie: `session=${login!.sessionToken}` };
};

describe("billing gate in the worker handler", () => {
  beforeAll(async () => {
    staffPasswordHash = await hashPassword("secret");
  });

  it.each([
    { name: "a payment failure stops business APIs", state: billingRecord("payment_failed"), path: "/api/products", method: "GET", blocked: true },
    { name: "an ended contract stops business APIs", state: billingRecord("active", "2026-12-27T00:00:00.000Z"), path: "/api/products", method: "GET", blocked: true },
    { name: "an active subscription is not stopped", state: billingRecord("active"), path: "/api/products", method: "GET", blocked: false },
    { name: "a tenant without a billing row is never stopped", state: null, path: "/api/products", method: "GET", blocked: false },
    { name: "a stopped Owner can still open the portal to pay", state: billingRecord("payment_failed"), path: "/api/billing/portal", method: "POST", blocked: false },
    { name: "a stopped Owner can still export the data", state: billingRecord("payment_failed"), path: "/api/tenant/export", method: "GET", blocked: false },
  ])("$name", async ({ state, path, method, blocked }) => {
    const { context, cookie } = await makeContext("owner", state);
    const response = await handleRequest(request(path, { method, headers: { cookie } }), context);
    expect(response.status === 402).toBe(blocked);
  });

  it("answers a stopped tenant with 402 and a Japanese error message", async () => {
    const { context, cookie } = await makeContext("owner", billingRecord("payment_failed"));
    const response = await handleRequest(request("/api/products", { headers: { cookie } }), context);
    expect(response.status).toBe(402);
    expect(await response.json()).toMatchObject({ code: "billing_suspended" });
  });

  it("does nothing while the SaaS flag is off, even for a suspended tenant", async () => {
    const { context, cookie } = await makeContext("owner", billingRecord("payment_failed"), false);
    const response = await handleRequest(request("/api/products", { headers: { cookie } }), context);
    expect(response.status).not.toBe(402);
  });
});
