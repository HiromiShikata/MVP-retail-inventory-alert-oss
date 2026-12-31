export type TenantDataExportPort = {
  findTenant(tenantId: string): Promise<{ id: string; dataDeletedAt: string | null } | null>;
  exportTenantRows(tenantId: string): Promise<Record<string, Array<Record<string, unknown>>>>;
};

export const exportTenantData = async (
  port: TenantDataExportPort,
  input: { tenantId: string; roleId: string; now: Date },
): Promise<
  | { kind: "ok"; fileName: string; body: string }
  | { kind: "forbidden" }
  | { kind: "not-found" }
> => {
  if (input.roleId !== "owner") return { kind: "forbidden" };
  const tenant = await port.findTenant(input.tenantId);
  if (!tenant || tenant.dataDeletedAt !== null) return { kind: "not-found" };
  const rows = await port.exportTenantRows(input.tenantId);
  const date = input.now.toISOString().slice(0, 10).replaceAll("-", "");
  return {
    kind: "ok",
    fileName: `tenant-export-${input.tenantId}-${date}.json`,
    body: JSON.stringify({ tenantId: input.tenantId, exportedAt: input.now.toISOString(), tables: rows }),
  };
};
