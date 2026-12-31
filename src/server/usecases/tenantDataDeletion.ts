import { isTenantDataDeletionDue } from "../domain/tenantDataRetention";

export class TenantDataDeletionFailedError extends Error {
  readonly failedTenantIds: string[];

  constructor(failedTenantIds: string[]) {
    super("Tenant data deletion failed");
    this.name = "TenantDataDeletionFailedError";
    this.failedTenantIds = failedTenantIds;
  }
}

export type TenantDataDeletionPort = {
  listTenantsWithContractEnd(): Promise<Array<{ tenantId: string; contractEndedAt: string | null; dataDeletedAt: string | null }>>;
  deleteTenantData(tenantId: string, deletedAt: string): Promise<Record<string, number>>;
};

export const deleteExpiredTenantData = async (
  port: TenantDataDeletionPort,
  input: { now: Date; enabled: boolean; log: (line: string) => void },
): Promise<{ skipped: true } | { skipped: false; deleted: Array<{ tenantId: string; counts: Record<string, number> }> }> => {
  if (!input.enabled) return { skipped: true };
  const deleted: Array<{ tenantId: string; counts: Record<string, number> }> = [];
  const failedTenantIds: string[] = [];
  for (const tenant of await port.listTenantsWithContractEnd()) {
    if (!isTenantDataDeletionDue(tenant, input.now.getTime())) continue;
    try {
      const counts = await port.deleteTenantData(tenant.tenantId, input.now.toISOString());
      deleted.push({ tenantId: tenant.tenantId, counts });
      input.log(`${tenant.tenantId}: deleted ${Object.values(counts).reduce((total, count) => total + count, 0)} rows`);
    } catch (error) {
      failedTenantIds.push(tenant.tenantId);
      input.log(`${tenant.tenantId}: deletion failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (failedTenantIds.length > 0) throw new TenantDataDeletionFailedError(failedTenantIds);
  return { skipped: false, deleted };
};
