/** @vitest-environment node */
import { describe, expect, it } from "vitest";
import { hashSessionToken } from "../domain/session";
import type { AuthDeps, SessionRecord, User } from "./ports";
import { findSessionUser, loginUser, logoutSession } from "./auth";
import { hashPassword } from "../domain/passwordHash";

class MemoryAuthFixture implements AuthDeps {
  private userData = new Map<string, User>();
  private sessionData = new Map<string, SessionRecord>();
  users = {
    get: async (id: string) => this.userData.get(id),
    upsert: async (user: User) => { this.userData.set(user.id, user); },
  };
  sessions = {
    create: async (tokenHash: string, record: SessionRecord) => { this.sessionData.set(tokenHash, record); },
    get: async (tokenHash: string) => this.sessionData.get(tokenHash),
    delete: async (tokenHash: string) => { this.sessionData.delete(tokenHash); },
    deleteForUser: async (userId: string) => { for (const [tokenHash, record] of this.sessionData) if (record.userId === userId) this.sessionData.delete(tokenHash); },
  };
  get sessionsMap() { return this.sessionData; }
}

const createDeps = async (): Promise<MemoryAuthFixture> => {
  const deps = new MemoryAuthFixture();
  await deps.users.upsert({ id: "staff", displayName: "担当者", passwordHash: await hashPassword("secret"), disabled: false });
  return deps;
};

describe("authentication use cases", () => {
  it("logs in an enabled user, stores only the token hash, and sets the exact expiry", async () => {
    const deps = await createDeps();
    const now = new Date("2026-12-20T00:00:00.000Z");
    const result = await loginUser(deps, { userId: "staff", password: "secret" }, now);
    expect(result?.expiresAt).toBe("2026-12-27T00:00:00.000Z");
    expect(result?.sessionToken).toBeTruthy();
    expect(deps.sessionsMap.has(result!.sessionToken)).toBe(false);
    expect(deps.sessionsMap.get(await hashSessionToken(result!.sessionToken))).toEqual({ userId: "staff", expiresAt: result!.expiresAt });
  });

  it("returns null for unknown, disabled, and wrong-password users", async () => {
    const deps = await createDeps();
    await deps.users.upsert({ id: "disabled", displayName: "停止", passwordHash: await hashPassword("secret"), disabled: true });
    const now = new Date("2026-12-20T00:00:00.000Z");
    const cases = [
      { userId: "missing", password: "secret" },
      { userId: "disabled", password: "secret" },
      { userId: "staff", password: "wrong" },
    ];
    for (const input of cases) expect(await loginUser(deps, input, now)).toBeNull();
  });

  it("finds only live sessions for enabled users and deletes sessions on logout", async () => {
    const deps = await createDeps();
    const token = "live-token";
    const tokenHash = await hashSessionToken(token);
    await deps.sessions.create(tokenHash, { userId: "staff", expiresAt: "2026-12-21T00:00:00.000Z" });
    expect(await findSessionUser(deps, token, new Date("2026-12-20T00:00:00.000Z"))).toEqual({ userId: "staff" });
    expect(await findSessionUser(deps, token, new Date("2026-12-21T00:00:00.000Z"))).toBeNull();
    await deps.users.upsert({ id: "staff", displayName: "担当者", passwordHash: await hashPassword("secret"), disabled: true });
    expect(await findSessionUser(deps, token, new Date("2026-12-20T00:00:00.000Z"))).toBeNull();
    await logoutSession(deps, token);
    expect(deps.sessionsMap.has(tokenHash)).toBe(false);
  });
});
