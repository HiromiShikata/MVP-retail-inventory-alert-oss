import * as client from "../../../api/client";
import type { AuthUser, Tenant } from "../../../api/client";

const STORAGE_KEY = "selectedTenantId";

const updateClientTenant = (tenantId: string): void => {
  const setSelectedTenantId = Object.hasOwn(client, "setSelectedTenantId")
    ? client.setSelectedTenantId
    : null;
  setSelectedTenantId?.(tenantId || null);
};

export const tenantRepository = {
  list: (): Promise<Tenant[]> =>
    client.api.tenants ? client.api.tenants() : Promise.resolve([]),
  current: (): Promise<AuthUser> => client.api.me(),
  selected: (): string => localStorage.getItem(STORAGE_KEY) ?? "",
  restore: (): string => {
    const tenantId = localStorage.getItem(STORAGE_KEY) ?? "";
    updateClientTenant(tenantId);
    return tenantId;
  },
  switch: (tenantId: string): void => {
    if (tenantId) localStorage.setItem(STORAGE_KEY, tenantId);
    else localStorage.removeItem(STORAGE_KEY);
    updateClientTenant(tenantId);
  },
};
