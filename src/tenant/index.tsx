import { useEffect, useState } from "react";
import type { Tenant } from "../api/client";
import { TenantSelector } from "./adapter/presentation/TenantSelector";
import { tenantRepository } from "./adapter/repository/tenantRepository";

export default function Tenant({
  onTenantChange,
}: {
  onTenantChange?: (tenantId: string) => void;
}) {
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [loadError, setLoadError] = useState(false);
  const [selectedTenantId, setSelectedTenantIdState] = useState(
    () => tenantRepository.restore?.() ?? tenantRepository.selected(),
  );

  useEffect(() => {
    tenantRepository
      .list()
      .then(setTenants)
      .catch((error) => {
        console.error(error);
        setLoadError(true);
        setTenants([]);
      });
  }, []);

  const selectTenant = (tenantId: string) => {
    setSelectedTenantIdState(tenantId);
    tenantRepository.switch(tenantId);
    onTenantChange?.(tenantId);
  };

  return (
    <TenantSelector
      tenants={tenants}
      selectedTenantId={selectedTenantId}
      onSelect={selectTenant}
      loadError={loadError}
      errorMessage={
        loadError ? "テナントの一覧を取得できませんでした" : undefined
      }
    />
  );
}
