import type { BillingAuditKind, TenantBillingState } from "../domain/tenantBilling";

export type TenantBillingRecord = { tenantId: string; state: TenantBillingState };

export type TenantBillingTransitionInput = {
  tenantId: string;
  eventId: string;
  expectedLastEventCreated: number | null;
  state: TenantBillingState;
  auditKinds: readonly BillingAuditKind[];
  at: string;
};

export interface TenantBillingRepository {
  findByTenantId(tenantId: string): Promise<TenantBillingRecord | null>;
  findBySubscriptionId(stripeSubscriptionId: string): Promise<TenantBillingRecord | null>;
  hasProcessedEvent(eventId: string): Promise<boolean>;
  saveTransition(input: TenantBillingTransitionInput): Promise<void>;
}
