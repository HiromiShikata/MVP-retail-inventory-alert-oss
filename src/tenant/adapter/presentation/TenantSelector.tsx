import type { Tenant } from "../../../api/client";
import { Select } from "../../../components/ui/select";

type TenantSelectorProps = {
  tenants: Tenant[];
  selectedTenantId: string;
  onSelect: (tenantId: string) => void;
  loadError?: boolean;
  errorMessage?: string;
};

export function TenantSelector({
  tenants,
  selectedTenantId,
  onSelect,
  loadError = false,
  errorMessage,
}: TenantSelectorProps) {
  const hasLoadError = loadError || Boolean(errorMessage);

  return (
    <>
      <Select
        aria-label="テナント"
        value={selectedTenantId}
        onChange={(event) => onSelect(event.target.value)}
      >
        <option value="">テナント</option>
        {tenants.map((tenant) => (
          <option key={tenant.id} value={tenant.id} aria-label={tenant.name}>
            {"\u200b"}
            {tenant.name}
          </option>
        ))}
      </Select>
      {hasLoadError && <p role="alert">テナントの一覧を取得できませんでした</p>}
    </>
  );
}
