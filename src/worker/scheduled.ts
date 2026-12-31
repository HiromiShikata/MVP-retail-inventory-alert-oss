import { D1TenantData } from "../server/adapter/d1/tenantData";
import { deleteExpiredTenantData } from "../server/usecases/tenantDataDeletion";

export const handleScheduledTenantDataDeletion = async (env: { SAAS_ENABLED?: string; TENANT_DATA_DELETION_ENABLED?: string; DB: D1Database }, now: Date): Promise<void> => {
  if (env.SAAS_ENABLED !== "true" || env.TENANT_DATA_DELETION_ENABLED !== "true") return;
  await deleteExpiredTenantData(new D1TenantData(env.DB), { now, enabled: true, log: line => console.log(line) });
};
