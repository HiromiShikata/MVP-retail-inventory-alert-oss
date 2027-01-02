import { ConcurrentBillingUpdateError, type TenantBillingState } from "../domain/tenantBilling";
import type { TenantBillingRecord, TenantBillingRepository, TenantBillingTransitionInput } from "./tenantBillingRepository";

export class InMemoryTenantBilling implements TenantBillingRepository {
  readonly states = new Map<string, TenantBillingState>();
  readonly processedEventIds = new Set<string>();
  readonly auditKinds: { tenantId: string; kind: string }[] = [];

  constructor(tenants: string[] = []) {
    for (const tenantId of tenants) this.states.set(tenantId, { billing: null, contractEndedAt: null });
  }

  async findByTenantId(tenantId: string): Promise<TenantBillingRecord | null> {
    const state = this.states.get(tenantId);
    return state === undefined ? null : { tenantId, state };
  }

  async findBySubscriptionId(stripeSubscriptionId: string): Promise<TenantBillingRecord | null> {
    for (const [tenantId, state] of this.states) {
      if (state.billing?.stripeSubscriptionId === stripeSubscriptionId) return { tenantId, state };
    }
    return null;
  }

  async hasProcessedEvent(eventId: string): Promise<boolean> {
    return this.processedEventIds.has(eventId);
  }

  async recordIgnoredEvent(eventId: string): Promise<void> {
    this.processedEventIds.add(eventId);
  }

  async saveTransition(input: TenantBillingTransitionInput): Promise<void> {
    if (this.processedEventIds.has(input.eventId)) throw new Error(`event ${input.eventId} already processed`);
    const stored = this.states.get(input.tenantId)?.billing?.lastEventCreated ?? null;
    if (stored !== input.expectedLastEventCreated) throw new ConcurrentBillingUpdateError(`billing state for ${input.tenantId} changed`);
    this.states.set(input.tenantId, input.state);
    this.processedEventIds.add(input.eventId);
    for (const kind of input.auditKinds) this.auditKinds.push({ tenantId: input.tenantId, kind });
  }
}
