import { env } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { D1TenantBilling } from "../adapter/d1/tenantBilling";
import { ConcurrentBillingUpdateError, type TenantBillingState } from "../domain/tenantBilling";

const migrations = import.meta.glob("../../../migrations/*.sql", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const database = env.DB;
const AT = "2027-01-01T00:00:00.000Z";
const SUBSCRIPTION = "sub_INTEGRATION";

const apply = async (sql: string) => {
  const statements = sql.split(";").map(value => value.trim()).filter(Boolean);
  for (const statement of statements) await database.prepare(statement).run();
};

const activeState: TenantBillingState = {
  billing: {
    stripeCustomerId: "cus_INTEGRATION",
    stripeSubscriptionId: SUBSCRIPTION,
    status: "active",
    paidPeriodEnd: null,
    cancelAtPeriodEnd: false,
    lastEventCreated: 1,
  },
  contractEndedAt: null,
};

describe("D1TenantBilling", () => {
  beforeAll(async () => {
    for (const path of Object.keys(migrations).sort()) if (!path.includes("_seed")) await apply(migrations[path]);
    await database.prepare("INSERT INTO tenants (id,name,created_at) VALUES ('T-BILLING-A','A',?)").bind(AT).run();
    await database.prepare("INSERT INTO tenants (id,name,created_at) VALUES ('T-BILLING-B','B',?)").bind(AT).run();
  }, 300000);

  it("a tenant without a billing row is found with no billing", async () => {
    const record = await new D1TenantBilling(database).findByTenantId("T-BILLING-B");
    expect(record).toEqual({ tenantId: "T-BILLING-B", state: { billing: null, contractEndedAt: null } });
  });

  it("a transition stores the subscription, marks the event, and writes an audit entry atomically", async () => {
    const repository = new D1TenantBilling(database);
    await repository.saveTransition({ tenantId: "T-BILLING-A", eventId: "evt_1", expectedLastEventCreated: null, state: activeState, auditKinds: ["billing.started"], at: AT });

    expect((await repository.findBySubscriptionId(SUBSCRIPTION))?.state.billing).toEqual(activeState.billing);
    expect(await repository.hasProcessedEvent("evt_1")).toBe(true);
    const audit = await database.prepare("SELECT kind, tenant_id FROM action_log WHERE tenant_id = 'T-BILLING-A' AND kind = 'billing.started'").all<{ kind: string; tenant_id: string }>();
    expect(audit.results).toEqual([{ kind: "billing.started", tenant_id: "T-BILLING-A" }]);
  });

  it("a repeated event id rolls back the whole transition", async () => {
    const repository = new D1TenantBilling(database);
    const changed: TenantBillingState = { billing: { ...activeState.billing!, status: "payment_failed" }, contractEndedAt: null };
    await expect(
      repository.saveTransition({ tenantId: "T-BILLING-A", eventId: "evt_1", expectedLastEventCreated: 1, state: changed, auditKinds: ["billing.payment_failed"], at: AT }),
    ).rejects.toThrow();
    expect((await repository.findByTenantId("T-BILLING-A"))?.state.billing?.status).toBe("active");
    const audit = await database.prepare("SELECT COUNT(*) AS n FROM action_log WHERE tenant_id = 'T-BILLING-A' AND kind = 'billing.payment_failed'").first<{ n: number }>();
    expect(audit?.n).toBe(0);
  });

  it("a contract end is written to the tenant's contract_ended_at", async () => {
    const repository = new D1TenantBilling(database);
    const ended: TenantBillingState = { billing: { ...activeState.billing!, status: "canceled", lastEventCreated: 5 }, contractEndedAt: "2027-02-01T00:00:00.000Z" };
    await repository.saveTransition({ tenantId: "T-BILLING-A", eventId: "evt_2", expectedLastEventCreated: 1, state: ended, auditKinds: ["billing.ended"], at: AT });
    const tenant = await database.prepare("SELECT contract_ended_at FROM tenants WHERE id = 'T-BILLING-A'").first<{ contract_ended_at: string }>();
    expect(tenant?.contract_ended_at).toBe("2027-02-01T00:00:00.000Z");
  });

  it("a transition computed from an outdated watermark writes nothing", async () => {
    const repository = new D1TenantBilling(database);
    const stale: TenantBillingState = { billing: { ...activeState.billing!, status: "payment_failed", lastEventCreated: 1000 }, contractEndedAt: "2027-03-01T00:00:00.000Z" };
    await expect(
      repository.saveTransition({ tenantId: "T-BILLING-A", eventId: "evt_stale", expectedLastEventCreated: 999, state: stale, auditKinds: ["billing.payment_failed"], at: AT }),
    ).rejects.toThrow(ConcurrentBillingUpdateError);
    expect(await repository.hasProcessedEvent("evt_stale")).toBe(false);
    const record = await repository.findByTenantId("T-BILLING-A");
    expect(record?.state.billing?.lastEventCreated).toBe(5);
    expect(record?.state.contractEndedAt).toBe("2027-02-01T00:00:00.000Z");
  });
});
