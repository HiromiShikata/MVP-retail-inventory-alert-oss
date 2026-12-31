import { describe, expect, it, vi } from "vitest";
import { deleteExpiredTenantData, type TenantDataDeletionPort } from "./tenantDataDeletion";

type TenantDataDeletionFailedError = { failedTenantIds: string[] };

const NOW = new Date("2026-12-28T00:00:00.000Z");
const tenants = [
  { tenantId: "T-DUE", contractEndedAt: "2026-09-29T00:00:00.000Z", dataDeletedAt: null },
  { tenantId: "T-NEVER", contractEndedAt: null, dataDeletedAt: null },
  { tenantId: "T-FRESH", contractEndedAt: "2026-12-18T00:00:00.000Z", dataDeletedAt: null },
  { tenantId: "T-DONE", contractEndedAt: "2026-09-29T00:00:00.000Z", dataDeletedAt: "2026-12-27T00:00:00.000Z" },
];
const makePort = (deleteTenantData: TenantDataDeletionPort["deleteTenantData"] = vi.fn(async () => ({ users: 2, stores: 1 }))): TenantDataDeletionPort => ({
  listTenantsWithContractEnd: vi.fn(async () => tenants),
  deleteTenantData,
});

describe("tenant data deletion use case", () => {
  it("skips all port calls when deletion is disabled", async () => {
    const current = makePort();
    await expect(deleteExpiredTenantData(current, { now: NOW, enabled: false, log: vi.fn() })).resolves.toEqual({ skipped: true });
    expect(current.listTenantsWithContractEnd).not.toHaveBeenCalled();
    expect(current.deleteTenantData).not.toHaveBeenCalled();
  });

  it("deletes only due tenants and reports the total count", async () => {
    const current = makePort();
    const log = vi.fn();
    await expect(deleteExpiredTenantData(current, { now: NOW, enabled: true, log })).resolves.toEqual({
      skipped: false,
      deleted: [{ tenantId: "T-DUE", counts: { users: 2, stores: 1 } }],
    });
    expect(current.deleteTenantData).toHaveBeenCalledWith("T-DUE", NOW.toISOString());
    expect(current.deleteTenantData).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith(expect.stringContaining("T-DUE"));
    expect(log).toHaveBeenCalledWith(expect.stringContaining("3"));
  });

  it("continues after a tenant deletion failure and throws the failed ids", async () => {
    const deleteTenantData = vi.fn(async (tenantId: string) => {
      if (tenantId === "T-DUE") throw new Error("cannot delete");
      return { rows: 1 };
    });
    const current = makePort(deleteTenantData);
    const log = vi.fn();
    await expect(deleteExpiredTenantData(current, { now: NOW, enabled: true, log })).rejects.toMatchObject<TenantDataDeletionFailedError>({
      failedTenantIds: ["T-DUE"],
    });
    expect(deleteTenantData).toHaveBeenCalledWith("T-DUE", NOW.toISOString());
    expect(log).toHaveBeenCalledWith(expect.stringContaining("T-DUE"));
  });
});
