import type { BillingAuditKind, TenantBilling, TenantBillingState, TenantBillingStatus } from "../../domain/tenantBilling";
import { ConcurrentBillingUpdateError } from "../../domain/tenantBilling";
import type { TenantBillingRecord, TenantBillingRepository, TenantBillingTransitionInput } from "../../usecases/tenantBillingRepository";

type D1StatementResult = { meta?: { changes?: number } };

type BillingRow = {
  id: string;
  contract_ended_at: string | null;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  status: TenantBillingStatus | null;
  paid_period_end: string | null;
  cancel_at_period_end: number | null;
  last_event_created: number | null;
};

const toRecord = (row: BillingRow): TenantBillingRecord => {
  const billing: TenantBilling | null =
    row.stripe_customer_id === null || row.stripe_subscription_id === null || row.status === null
      ? null
      : {
          stripeCustomerId: row.stripe_customer_id,
          stripeSubscriptionId: row.stripe_subscription_id,
          status: row.status,
          paidPeriodEnd: row.paid_period_end,
          cancelAtPeriodEnd: row.cancel_at_period_end === 1,
          lastEventCreated: row.last_event_created ?? 0,
        };
  return { tenantId: row.id, state: { billing, contractEndedAt: row.contract_ended_at } };
};

const BILLING_SELECT =
  "SELECT t.id, t.contract_ended_at, b.stripe_customer_id, b.stripe_subscription_id, b.status, b.paid_period_end, b.cancel_at_period_end, b.last_event_created FROM tenants t LEFT JOIN tenant_billing b ON b.tenant_id = t.id";

export class D1TenantBilling implements TenantBillingRepository {
  constructor(private readonly db: D1Database) {}

  async findByTenantId(tenantId: string): Promise<TenantBillingRecord | null> {
    const row = await this.db.prepare(`${BILLING_SELECT} WHERE t.id = ?`).bind(tenantId).first<BillingRow>();
    return row ? toRecord(row) : null;
  }

  async findBySubscriptionId(stripeSubscriptionId: string): Promise<TenantBillingRecord | null> {
    const row = await this.db
      .prepare(`${BILLING_SELECT} WHERE b.stripe_subscription_id = ?`)
      .bind(stripeSubscriptionId)
      .first<BillingRow>();
    return row ? toRecord(row) : null;
  }

  async hasProcessedEvent(eventId: string): Promise<boolean> {
    const row = await this.db.prepare("SELECT event_id FROM stripe_processed_events WHERE event_id = ?").bind(eventId).first();
    return row !== null;
  }

  async recordIgnoredEvent(eventId: string, at: string): Promise<void> {
    await this.db.prepare("INSERT OR IGNORE INTO stripe_processed_events (event_id, processed_at) VALUES (?, ?)").bind(eventId, at).run();
  }

  async saveTransition(input: TenantBillingTransitionInput): Promise<void> {
    const { tenantId, eventId, expectedLastEventCreated, state, auditKinds, at } = input;
    const guard = "EXISTS (SELECT 1 FROM stripe_processed_events WHERE event_id = ? AND processed_at = ?)";
    const claim =
      expectedLastEventCreated === null
        ? this.db
            .prepare("INSERT INTO stripe_processed_events (event_id, processed_at) SELECT ?, ? WHERE NOT EXISTS (SELECT 1 FROM tenant_billing WHERE tenant_id = ?)")
            .bind(eventId, at, tenantId)
        : this.db
            .prepare("INSERT INTO stripe_processed_events (event_id, processed_at) SELECT ?, ? WHERE EXISTS (SELECT 1 FROM tenant_billing WHERE tenant_id = ? AND last_event_created = ?)")
            .bind(eventId, at, tenantId, expectedLastEventCreated);
    const statements: D1PreparedStatement[] = [claim];
    if (state.billing !== null) {
      const billing = state.billing;
      statements.push(
        this.db
          .prepare(
            `INSERT INTO tenant_billing (tenant_id, stripe_customer_id, stripe_subscription_id, status, paid_period_end, cancel_at_period_end, last_event_created, updated_at) SELECT ?,?,?,?,?,?,?,? WHERE ${guard} ON CONFLICT(tenant_id) DO UPDATE SET stripe_customer_id=excluded.stripe_customer_id, stripe_subscription_id=excluded.stripe_subscription_id, status=excluded.status, paid_period_end=excluded.paid_period_end, cancel_at_period_end=excluded.cancel_at_period_end, last_event_created=excluded.last_event_created, updated_at=excluded.updated_at`,
          )
          .bind(
            tenantId,
            billing.stripeCustomerId,
            billing.stripeSubscriptionId,
            billing.status,
            billing.paidPeriodEnd,
            billing.cancelAtPeriodEnd ? 1 : 0,
            billing.lastEventCreated,
            at,
            eventId,
            at,
          ),
      );
    }
    statements.push(
      this.db.prepare(`UPDATE tenants SET contract_ended_at = ? WHERE id = ? AND ${guard}`).bind(state.contractEndedAt, tenantId, eventId, at),
    );
    for (const kind of auditKinds) statements.push(this.auditStatement(tenantId, kind, state, at, eventId));
    const results = await this.db.batch(statements);
    const claimed = (results[0] as D1StatementResult | undefined)?.meta?.changes ?? 0;
    if (claimed === 0) throw new ConcurrentBillingUpdateError(`billing state for ${tenantId} changed while processing ${eventId}`);
  }

  private auditStatement(tenantId: string, kind: BillingAuditKind, state: TenantBillingState, at: string, eventId: string): D1PreparedStatement {
    const after = JSON.stringify({
      status: state.billing?.status ?? null,
      cancelAtPeriodEnd: state.billing?.cancelAtPeriodEnd ?? false,
      paidPeriodEnd: state.billing?.paidPeriodEnd ?? null,
      contractEndedAt: state.contractEndedAt,
    });
    return this.db
      .prepare("INSERT INTO action_log (id,kind,target,before,after,at,tenant_id,actor_user_id,actor_name) SELECT ?,?,?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM stripe_processed_events WHERE event_id = ? AND processed_at = ?)")
      .bind(crypto.randomUUID(), kind, tenantId, JSON.stringify(null), after, at, tenantId, null, null, eventId, at);
  }
}
