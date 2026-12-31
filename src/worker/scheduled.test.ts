import { describe, expect, it, vi } from "vitest";
import { handleScheduledTenantDataDeletion } from "./scheduled";

const NOW = new Date("2026-12-28T00:00:00.000Z");
const dbThatMustNotBeTouched = { prepare: () => { throw new Error("DB must not be touched"); } } as never;

describe("scheduled tenant data deletion", () => {
  it.each([
    { saas: undefined, deletion: "true" },
    { saas: "false", deletion: "true" },
    { saas: "true", deletion: undefined },
    { saas: "true", deletion: "false" },
  ])("does not touch the database unless both switches are true ($saas/$deletion)", async ({ saas, deletion }) => {
    await expect(handleScheduledTenantDataDeletion({ SAAS_ENABLED: saas, TENANT_DATA_DELETION_ENABLED: deletion, DB: dbThatMustNotBeTouched }, NOW)).resolves.toBeUndefined();
  });

  it("propagates a deletion failure when both switches enable the job", async () => {
    const db = { prepare: vi.fn() } as never;
    await expect(handleScheduledTenantDataDeletion({ SAAS_ENABLED: "true", TENANT_DATA_DELETION_ENABLED: "true", DB: db }, NOW)).rejects.toThrow();
  });
});
