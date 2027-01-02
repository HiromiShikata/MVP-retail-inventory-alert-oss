import { env } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import migration1 from "../../../migrations/0001_init.sql?raw";
import migration2 from "../../../migrations/0002_seed.sql?raw";
import migration3 from "../../../migrations/0003_thresholds.sql?raw";
import migration4 from "../../../migrations/0004_voucher_store.sql?raw";
import migration5 from "../../../migrations/0005_market_price.sql?raw";
import migration6 from "../../../migrations/0006_return_deadline.sql?raw";
import migration7 from "../../../migrations/0007_auth.sql?raw";
import migration8 from "../../../migrations/0008_tenancy_roles_org.sql?raw";
import migration25 from "../../../migrations/0025_two_factor.sql?raw";
import migration26 from "../../../migrations/0026_audit_log_actor.sql?raw";
import migration40 from "../../../migrations/0040_sso.sql?raw";
import { D1TwoFactorRepository } from "../adapter/d1/twoFactor";
import { D1AuthDeps } from "../adapter/d1/auth";
import { hashPassword } from "../domain/passwordHash";
import {
  createTotpSecret,
  totpCodeAtCounter,
  totpCounterAt,
} from "../domain/totp";
import { handleRequest } from "../../worker/handler";

const database = env.DB;
const applyMigration = async (sql: string) => {
  const statements = sql
    .split(";")
    .map((value) => value.trim())
    .filter(Boolean);
  for (let index = 0; index < statements.length; index += 50)
    await database.batch(
      statements
        .slice(index, index + 50)
        .map((statement) => database.prepare(statement)),
    );
};

describe("D1 two-factor authentication", () => {
  beforeAll(async () => {
    await applyMigration(migration1);
    if (
      !(
        await database
          .prepare("SELECT COUNT(*) count FROM products")
          .first<{ count: number }>()
      )?.count
    )
      await applyMigration(migration2);
    await applyMigration(migration3);
    await applyMigration(migration4);
    await applyMigration(migration5);
    await applyMigration(migration6);
    await applyMigration(migration7);
    await applyMigration(migration8);
    await applyMigration(migration25);
    await applyMigration(migration26);
    await applyMigration(migration40);
  });

  it("accepts the pending enrollment counter", async () => {
    const repository = new D1TwoFactorRepository(database);

    await repository.savePendingEnrollment("U-2FA-PENDING", createTotpSecret());

    expect(await repository.consumeTotpCounter("U-2FA-PENDING", 20)).toBe(true);
  });

  it("rejects the confirmation counter after enabling enrollment", async () => {
    const repository = new D1TwoFactorRepository(database);

    await repository.savePendingEnrollment("U-2FA-ENABLE", createTotpSecret());
    expect(await repository.consumeTotpCounter("U-2FA-ENABLE", 30)).toBe(true);
    await repository.enableEnrollment(
      "U-2FA-ENABLE",
      "2026-12-20T00:00:00.000Z",
      [],
    );

    expect(await repository.consumeTotpCounter("U-2FA-ENABLE", 30)).toBe(false);
    expect(await repository.consumeTotpCounter("U-2FA-ENABLE", 31)).toBe(true);
  });

  it("resets the used counter when saving a pending enrollment again", async () => {
    const repository = new D1TwoFactorRepository(database);

    await repository.savePendingEnrollment("U-2FA-RESET", createTotpSecret());
    expect(await repository.consumeTotpCounter("U-2FA-RESET", 40)).toBe(true);
    await repository.savePendingEnrollment("U-2FA-RESET", createTotpSecret());

    expect(await repository.consumeTotpCounter("U-2FA-RESET", 40)).toBe(true);
  });

  it("persists only hashes and enforces single-use counters, recovery codes, and challenges", async () => {
    const repository = new D1TwoFactorRepository(database);
    const secret = createTotpSecret();
    await repository.savePendingEnrollment("U-2FA", secret);
    await repository.enableEnrollment("U-2FA", "2026-12-20T00:00:00.000Z", [
      "hash-a",
    ]);
    expect(await repository.getEnrollment("U-2FA")).toMatchObject({
      userId: "U-2FA",
      secret,
      enabledAt: "2026-12-20T00:00:00.000Z",
    });
    expect(await repository.consumeTotpCounter("U-2FA", 10)).toBe(true);
    expect(await repository.consumeTotpCounter("U-2FA", 10)).toBe(false);
    expect(
      await repository.consumeRecoveryCode(
        "U-2FA",
        "hash-a",
        "2026-12-20T00:01:00.000Z",
      ),
    ).toBe(true);
    expect(
      await repository.consumeRecoveryCode(
        "U-2FA",
        "hash-a",
        "2026-12-20T00:02:00.000Z",
      ),
    ).toBe(false);
    await repository.createChallenge("challenge-hash", {
      userId: "U-2FA",
      expiresAt: "2026-12-20T00:05:00.000Z",
    });
    expect(await repository.deleteChallenge("challenge-hash")).toBe(true);
    expect(await repository.deleteChallenge("challenge-hash")).toBe(false);
    const rows = await database
      .prepare("SELECT code_hash FROM user_recovery_codes WHERE user_id=?")
      .bind("U-2FA")
      .all<{ code_hash: string }>();
    expect(
      rows.results.map((row: { code_hash: string }) => row.code_hash),
    ).toEqual(["hash-a"]);
    expect(
      rows.results.some((row: { code_hash: string }) =>
        row.code_hash.includes("challenge"),
      ),
    ).toBe(false);
  });

  it("persists the SSO origin of a login challenge", async () => {
    const repository = new D1TwoFactorRepository(database);
    const challenge = {
      userId: "U-2FA-SSO-ORIGIN",
      expiresAt: "2026-12-20T00:05:00.000Z",
      ssoIssued: true,
    };
    await repository.createChallenge("sso-origin-hash", challenge);
    expect(await repository.getChallenge("sso-origin-hash")).toMatchObject({
      userId: "U-2FA-SSO-ORIGIN",
      expiresAt: "2026-12-20T00:05:00.000Z",
      ssoIssued: true,
    });
  });

  it("locks on the tenth attempt, unlocks after 900 seconds, and deletes all enrollment rows", async () => {
    const repository = new D1TwoFactorRepository(database);
    const secret = createTotpSecret();
    await repository.savePendingEnrollment("U-LOCK", secret);
    await repository.enableEnrollment("U-LOCK", "2026-12-20T00:00:00.000Z", [
      "recovery-hash",
    ]);
    const beforeLock = new Date("2026-12-20T00:00:00.000Z");
    for (let attempt = 0; attempt < 10; attempt += 1)
      expect(await repository.claimAttempt("U-LOCK", beforeLock)).toBe(true);
    expect(await repository.claimAttempt("U-LOCK", beforeLock)).toBe(false);
    expect(
      await repository.claimAttempt(
        "U-LOCK",
        new Date("2026-12-20T00:15:00.000Z"),
      ),
    ).toBe(true);
    await repository.deleteEnrollment("U-LOCK");
    expect(await repository.getEnrollment("U-LOCK")).toBeUndefined();
    const rows = await database
      .prepare("SELECT user_id FROM user_recovery_codes WHERE user_id=?")
      .bind("U-LOCK")
      .all();
    expect(rows.results).toEqual([]);
  });

  it("runs the D1 login flow through verification and enrollment", async () => {
    const auth = new D1AuthDeps(database);
    await auth.users.upsert({
      id: "U-2FA-LOGIN",
      displayName: "二要素利用者",
      passwordHash: await hashPassword("secret"),
      disabled: false,
      tenantId: "T-SAMPLE",
    });
    const secret = createTotpSecret();
    await auth.twoFactor.savePendingEnrollment("U-2FA-LOGIN", secret);
    await auth.twoFactor.enableEnrollment(
      "U-2FA-LOGIN",
      "2026-12-20T00:00:00.000Z",
      [],
    );
    const response = await handleRequest(
      new Request("https://test.local/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ userId: "U-2FA-LOGIN", password: "secret" }),
        headers: { "content-type": "application/json" },
      }),
      {
        auth,
        rateLimits: { disabledForLocalDevelopment: true },
        assets: { fetch: async () => new Response("asset") },
        now: () => new Date("2026-12-20T00:00:00.000Z"),
        saasEnabled: true,
      },
    );
    expect(await response.json()).toMatchObject({ twoFactor: "verify" });
    const now = new Date("2026-12-20T00:00:00.000Z");
    expect(
      await totpCodeAtCounter(secret, totpCounterAt(now.getTime())),
    ).toMatch(/^\d{6}$/);
  });

  it("records account enrollment, disable, and recovery-code regeneration without secrets", async () => {
    const auth = new D1AuthDeps(database);
    const userId = "U-2FA-AUDIT-ACCOUNT";
    await auth.twoFactor.setRequiredForTenant("T-SAMPLE", false);
    await auth.users.upsert({
      id: userId,
      displayName: "監査利用者",
      passwordHash: await hashPassword("secret"),
      disabled: false,
      tenantId: "T-SAMPLE",
    });
    const login = await handleRequest(
      new Request("https://test.local/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ userId, password: "secret" }),
        headers: { "content-type": "application/json" },
      }),
      {
        auth,
        rateLimits: { disabledForLocalDevelopment: true },
        assets: { fetch: async () => new Response("asset") },
        now: () => new Date("2026-12-20T00:00:00.000Z"),
        saasEnabled: true,
      },
    );
    const cookie = login.headers.get("set-cookie")!;
    expect(login.status).toBe(200);
    const send = async (path: string, init: RequestInit) =>
      handleRequest(new Request(`https://test.local${path}`, {
        ...init,
        headers: { cookie, ...(init.headers ?? {}) },
      }), {
        auth,
        rateLimits: { disabledForLocalDevelopment: true },
        assets: { fetch: async () => new Response("asset") },
        now: () => new Date("2026-12-20T00:00:00.000Z"),
        saasEnabled: true,
      });

    const setup = await send("/api/two-factor/setup", {
      method: "POST",
      body: JSON.stringify({ password: "secret" }),
      headers: { "content-type": "application/json" },
    });
    expect(setup.status).toBe(200);
    const setupBody = (await setup.json()) as { secret: string };
    const code = await totpCodeAtCounter(
      setupBody.secret,
      totpCounterAt(new Date("2026-12-20T00:00:00.000Z").getTime()),
    );
    const enabled = await send("/api/two-factor/enable", {
      method: "POST",
      body: JSON.stringify({ code }),
      headers: { "content-type": "application/json" },
    });
    expect(enabled.status).toBe(200);
    const regenerated = await send("/api/two-factor/recovery-codes", {
      method: "POST",
      body: JSON.stringify({ password: "secret" }),
      headers: { "content-type": "application/json" },
    });
    expect(regenerated.status).toBe(200);
    const disabled = await send("/api/two-factor", {
      method: "DELETE",
      body: JSON.stringify({ password: "secret" }),
      headers: { "content-type": "application/json" },
    });
    expect(disabled.status).toBe(200);

    const rows = await database.prepare(
      "SELECT kind,before,after FROM action_log WHERE tenant_id=? AND actor_user_id=? ORDER BY rowid",
    ).bind("T-SAMPLE", userId).all<{ kind: string; before: string | null; after: string | null }>();
    expect(rows.results.map((row: { kind: string; before: string | null; after: string | null }) => row.kind)).toEqual([
      "login",
      "two-factor-enable",
      "two-factor-recovery-codes-regenerate",
      "two-factor-disable",
    ]);
    const serialized = JSON.stringify(rows.results);
    expect(serialized).not.toContain(setupBody.secret);
    expect(serialized).not.toContain("secret");
    expect(serialized).not.toContain("recoveryCodes");
  });

  it("records login once only after two-factor verification and records enrollment-at-login", async () => {
    const auth = new D1AuthDeps(database);
    const verifiedUserId = "U-2FA-AUDIT-VERIFY";
    const enrollUserId = "U-2FA-AUDIT-ENROLL";
    for (const userId of [verifiedUserId, enrollUserId])
      await auth.users.upsert({
        id: userId,
        displayName: userId,
        passwordHash: await hashPassword("secret"),
        disabled: false,
        tenantId: "T-SAMPLE",
      });
    const secret = createTotpSecret();
    await auth.twoFactor.savePendingEnrollment(verifiedUserId, secret);
    await auth.twoFactor.enableEnrollment(verifiedUserId, "2026-12-20T00:00:00.000Z", []);
    const context = {
      auth,
      rateLimits: { disabledForLocalDevelopment: true },
      assets: { fetch: async () => new Response("asset") },
      now: () => new Date("2026-12-20T00:00:00.000Z"),
      saasEnabled: true,
    };
    const login = (userId: string) => handleRequest(new Request("https://test.local/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ userId, password: "secret" }),
      headers: { "content-type": "application/json" },
    }), context);
    const verifyChallenge = await login(verifiedUserId);
    const challengeToken = ((await verifyChallenge.json()) as { challengeToken: string }).challengeToken;
    const failed = await handleRequest(new Request("https://test.local/api/auth/login/verify", {
      method: "POST",
      body: JSON.stringify({ challengeToken, code: "000000" }),
      headers: { "content-type": "application/json" },
    }), context);
    expect(failed.status).toBe(400);
    const code = await totpCodeAtCounter(secret, totpCounterAt(new Date("2026-12-20T00:00:00.000Z").getTime()));
    const verified = await handleRequest(new Request("https://test.local/api/auth/login/verify", {
      method: "POST",
      body: JSON.stringify({ challengeToken, code }),
      headers: { "content-type": "application/json" },
    }), context);
    expect(verified.status).toBe(200);

    await auth.twoFactor.setRequiredForTenant("T-SAMPLE", true);
    const enroll = await login(enrollUserId);
    const enrollBody = await enroll.json() as { challengeToken: string; secret: string };
    const enrollCode = await totpCodeAtCounter(enrollBody.secret, totpCounterAt(new Date("2026-12-20T00:00:00.000Z").getTime()));
    const enrolled = await handleRequest(new Request("https://test.local/api/auth/login/enroll", {
      method: "POST",
      body: JSON.stringify({ challengeToken: enrollBody.challengeToken, code: enrollCode }),
      headers: { "content-type": "application/json" },
    }), context);
    expect(enrolled.status).toBe(200);

    const rows = await database.prepare(
      "SELECT kind,before,after FROM action_log WHERE tenant_id=? AND actor_user_id IN (?,?) ORDER BY rowid",
    ).bind("T-SAMPLE", verifiedUserId, enrollUserId).all<{ kind: string; before: string | null; after: string | null }>();
    expect(rows.results.filter((row: { kind: string; before: string | null; after: string | null }) => row.kind === "login")).toHaveLength(2);
    expect(rows.results.filter((row: { kind: string; before: string | null; after: string | null }) => row.kind === "login" && JSON.parse(row.before ?? "null") === null && JSON.parse(row.after ?? "null") === null)).toHaveLength(2);
    expect(rows.results.filter((row: { kind: string; before: string | null; after: string | null }) => row.kind === "two-factor-enable")).toHaveLength(1);
    expect(JSON.stringify(rows.results)).not.toContain(enrollBody.secret);
    expect(JSON.stringify(rows.results)).not.toContain("recoveryCodes");
  });

  it("records the tenant two-factor requirement update without secrets", async () => {
    const auth = new D1AuthDeps(database);
    const userId = "U-2FA-AUDIT-REQUIREMENT";
    await auth.twoFactor.setRequiredForTenant("T-SAMPLE", false);
    await auth.users.upsert({
      id: userId,
      displayName: "Owner",
      passwordHash: await hashPassword("secret"),
      disabled: false,
      roleId: "owner",
      tenantId: "T-SAMPLE",
    });
    const login = await handleRequest(new Request("https://test.local/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ userId, password: "secret" }),
      headers: { "content-type": "application/json" },
    }), { auth, rateLimits: { disabledForLocalDevelopment: true }, assets: { fetch: async () => new Response("asset") }, now: () => new Date("2026-12-20T00:00:00.000Z"), saasEnabled: true });
    const response = await handleRequest(new Request("https://test.local/api/tenant-settings/two-factor", {
      method: "PUT",
      body: JSON.stringify({ required: true }),
      headers: { "content-type": "application/json", cookie: login.headers.get("set-cookie")! },
    }), { auth, rateLimits: { disabledForLocalDevelopment: true }, assets: { fetch: async () => new Response("asset") }, now: () => new Date("2026-12-20T00:00:00.000Z"), saasEnabled: true });
    expect(response.status).toBe(200);
    const rows = await database.prepare(
      "SELECT kind,before,after FROM action_log WHERE tenant_id=? AND actor_user_id=? ORDER BY rowid",
    ).bind("T-SAMPLE", userId).all<{ kind: string; before: string | null; after: string | null }>();
    expect(rows.results.at(-1)?.kind).toBe("two-factor-requirement-update");
    expect(JSON.stringify(rows.results)).not.toMatch(/password|secret|recovery|token/i);
  });
});
