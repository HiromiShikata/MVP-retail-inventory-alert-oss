export const TENANT_DATA_RETENTION_DAYS = 90;
export const TENANT_DATA_DELETION_ENV_NAME = "TENANT_DATA_DELETION_ENABLED";

export const isTenantDataDeletionEnabled = (value: string | undefined): boolean => value === "true";

export const isTenantDataDeletionDue = (
  tenant: { contractEndedAt: string | null; dataDeletedAt: string | null },
  nowMs: number,
): boolean =>
  tenant.contractEndedAt !== null &&
  tenant.dataDeletedAt === null &&
  nowMs >= Date.parse(tenant.contractEndedAt) + TENANT_DATA_RETENTION_DAYS * 86400000;

export const tenantDataRetentionEndsAt = (contractEndedAt: string): string =>
  new Date(Date.parse(contractEndedAt) + TENANT_DATA_RETENTION_DAYS * 86400000).toISOString();
