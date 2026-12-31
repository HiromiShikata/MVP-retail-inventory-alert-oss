import { describe, expect, it } from "vitest";
import {
  TENANT_DATA_DELETION_ENV_NAME,
  TENANT_DATA_RETENTION_DAYS,
  isTenantDataDeletionDue,
  isTenantDataDeletionEnabled,
  tenantDataRetentionEndsAt,
} from "./tenantDataRetention";

const NOW = new Date("2026-12-28T00:00:00.000Z").getTime();

describe("tenant data retention", () => {
  it("defines the 90-day retention contract and environment switch", () => {
    expect(TENANT_DATA_RETENTION_DAYS).toBe(90);
    expect(TENANT_DATA_DELETION_ENV_NAME).toBe("TENANT_DATA_DELETION_ENABLED");
    expect(isTenantDataDeletionEnabled("true")).toBe(true);
    expect(isTenantDataDeletionEnabled(undefined)).toBe(false);
    expect(isTenantDataDeletionEnabled("TRUE")).toBe(false);
    expect(isTenantDataDeletionEnabled("1")).toBe(false);
  });

  it.each([
    { description: "never ended", contractEndedAt: null, dataDeletedAt: null, nowMs: NOW, due: false },
    { description: "already deleted", contractEndedAt: "2026-09-29T00:00:00.000Z", dataDeletedAt: "2026-12-28T00:00:00.000Z", nowMs: NOW, due: false },
    { description: "one millisecond before 90 days", contractEndedAt: "2026-09-29T00:00:00.000Z", dataDeletedAt: null, nowMs: NOW - 1, due: false },
    { description: "exactly 90 days after ending", contractEndedAt: "2026-09-29T00:00:00.000Z", dataDeletedAt: null, nowMs: NOW, due: true },
  ])("returns $due when a tenant is $description", ({ contractEndedAt, dataDeletedAt, nowMs, due }) => {
    expect(isTenantDataDeletionDue({ contractEndedAt, dataDeletedAt }, nowMs)).toBe(due);
  });

  it("calculates the retention end as an ISO UTC timestamp", () => {
    expect(tenantDataRetentionEndsAt("2026-09-29T00:00:00.000Z")).toBe("2026-12-28T00:00:00.000Z");
  });
});
