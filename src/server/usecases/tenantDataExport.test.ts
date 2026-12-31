import { describe, expect, it, vi } from "vitest";
import { exportTenantData, type TenantDataExportPort } from "./tenantDataExport";

const NOW = new Date("2026-12-28T00:00:00.000Z");
const rows = { stores: [{ id: "S-A", tenant_id: "T-A" }], products: [{ id: "P-A", tenant_id: "T-A" }] };
const port = (tenant: { id: string; dataDeletedAt: string | null } | null): TenantDataExportPort => ({
  findTenant: vi.fn(async () => tenant),
  exportTenantRows: vi.fn(async () => rows),
});

describe("tenant data export use case", () => {
  it.each([
    { description: "a non-owner", roleId: "member", tenant: { id: "T-A", dataDeletedAt: null }, kind: "forbidden" },
    { description: "a missing tenant", roleId: "owner", tenant: null, kind: "not-found" },
    { description: "an already deleted tenant", roleId: "owner", tenant: { id: "T-A", dataDeletedAt: "2026-12-28T00:00:00.000Z" }, kind: "not-found" },
  ] as const)("returns $kind for $description without exporting rows", async ({ roleId, tenant, kind }) => {
    const current = port(tenant);
    await expect(exportTenantData(current, { tenantId: "T-A", roleId, now: NOW })).resolves.toEqual({ kind });
    expect(current.findTenant).toHaveBeenCalledTimes(tenant === null || roleId !== "owner" ? (roleId === "owner" ? 1 : 0) : 1);
    expect(current.exportTenantRows).not.toHaveBeenCalled();
  });

  it("returns the dated attachment name and JSON export body for the owner", async () => {
    const current = port({ id: "T-A", dataDeletedAt: null });
    const result = await exportTenantData(current, { tenantId: "T-A", roleId: "owner", now: NOW });
    expect(result).toEqual({
      kind: "ok",
      fileName: "tenant-export-T-A-20261228.json",
      body: expect.any(String),
    });
    expect(JSON.parse(result.kind === "ok" ? result.body : "{}" )).toEqual({
      tenantId: "T-A",
      exportedAt: NOW.toISOString(),
      tables: rows,
    });
  });
});
