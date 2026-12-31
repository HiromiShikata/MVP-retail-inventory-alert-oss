/** @vitest-environment node */
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildUserUpsertSql, generatePassword, resolveTenantId } from "./user-upsert";

describe("user upsert script", () => {
  afterEach(() => vi.restoreAllMocks());

  it("builds executable upsert SQL with escaped literals", () => {
    const sql = buildUserUpsertSql("o'neill", "担当者's name", "pbkdf2-sha256$100000$hash");
    expect(sql).toContain("INSERT INTO users");
    expect(sql).toContain("'o''neill'");
    expect(sql).toContain("'担当者''s name'");
    expect(sql).toContain("'pbkdf2-sha256$100000$hash'");
    expect(sql).toContain("ON CONFLICT(id) DO UPDATE SET password_hash=");
  });

  it("generates exact-length passwords using only the allowed alphabet", () => {
    const first = generatePassword(32);
    const second = generatePassword(32);
    expect(first).toHaveLength(32);
    expect(second).toHaveLength(32);
    expect(first).toMatch(/^[A-Za-z0-9]+$/);
    expect(second).toMatch(/^[A-Za-z0-9]+$/);
    expect(second).not.toBe(first);
  });

  it("rejects out-of-range random bytes without shortening the password", () => {
    const getRandomValues = vi.spyOn(globalThis.crypto, "getRandomValues");
    getRandomValues.mockImplementationOnce((array) => {
      (array as Uint8Array).fill(255);
      return array;
    }).mockImplementation((array) => {
      (array as Uint8Array).fill(0);
      return array;
    });

    expect(generatePassword(4)).toBe("AAAA");
    expect(getRandomValues).toHaveBeenCalledTimes(2);
  });
});

describe("resolveTenantId", () => {
  it("requires an explicit --tenant value for a remote write", () => {
    expect(() => resolveTenantId(["node", "user-upsert.ts", "--remote"], "--remote")).toThrow("--remote requires --tenant <tenant-id>");
    expect(() => resolveTenantId(["node", "user-upsert.ts", "--remote", "--tenant"], "--remote")).toThrow("--remote requires --tenant <tenant-id>");
  });

  it("uses the given tenant for a remote write", () => {
    expect(resolveTenantId(["node", "user-upsert.ts", "--remote", "--tenant", "T-EXAMPLE"], "--remote")).toBe("T-EXAMPLE");
  });

  it("uses the sample tenant for a local write without --tenant", () => {
    expect(resolveTenantId(["node", "user-upsert.ts", "--local"], "--local")).toBe("T-SAMPLE");
  });

  it("keeps the explicit no-tenant form for a local write", () => {
    expect(resolveTenantId(["node", "user-upsert.ts", "--local", "--tenant"], "--local")).toBeNull();
  });
});

describe("user upsert entry point", () => {
  const script = fileURLToPath(new URL("./user-upsert.ts", import.meta.url));

  it("prints the usage error and exits non-zero when run without arguments", () => {
    const result = spawnSync(process.execPath, [script], { encoding: "utf8", env: { ...process.env, USER_PASSWORD: "" } });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("Usage requires");
  });

  it("rejects a remote write without --tenant before any database command runs", () => {
    const result = spawnSync(process.execPath, [script, "--user-id", "u", "--display-name", "d", "--remote"], { encoding: "utf8", env: { ...process.env, USER_PASSWORD: "x" } });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("--remote requires --tenant <tenant-id>");
  });
});
