/** @vitest-environment node */
import { describe, expect, it } from "vitest";
import { MemoryAuthDeps } from "../adapter/memory/auth";
import { hashPassword, verifyPassword } from "../domain/passwordHash";
import { loginUser } from "./auth";

const legacyPbkdf2Hash = async (password: string) => {
  const salt = Uint8Array.from({ length: 16 }, (_, index) => index + 7);
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: 100000, hash: "SHA-256" }, key, 256);
  const encode = (value: Uint8Array) => btoa(String.fromCharCode(...value));
  return `pbkdf2-sha256$100000$${encode(salt)}$${encode(new Uint8Array(bits))}`;
};

const setup = async (password: string) => {
  const auth = new MemoryAuthDeps();
  const legacyHash = await legacyPbkdf2Hash(password);
  await auth.users.upsert({ id: "staff", displayName: "担当者", passwordHash: legacyHash, disabled: false });
  return { auth, legacyHash };
};

describe("login with a legacy password hash", () => {
  it("replaces the legacy hash with an Argon2id hash after a successful login", async () => {
    const { auth, legacyHash } = await setup("secret");
    const login = await loginUser(auth, { userId: "staff", password: "secret" }, new Date("2026-12-20T00:00:00.000Z"));
    expect(login).not.toBeNull();
    const stored = await auth.users.get("staff");
    expect(stored?.passwordHash).not.toBe(legacyHash);
    expect(stored?.passwordHash.startsWith("argon2id$v=19$m=19456,t=2,p=1$")).toBe(true);
    expect(await verifyPassword("secret", stored!.passwordHash)).toBe(true);
  });

  it("keeps the legacy hash when the password is wrong", async () => {
    const { auth, legacyHash } = await setup("secret");
    const login = await loginUser(auth, { userId: "staff", password: "wrong" }, new Date("2026-12-20T00:00:00.000Z"));
    expect(login).toBeNull();
    expect((await auth.users.get("staff"))?.passwordHash).toBe(legacyHash);
  });

  it("does not undo a disable made while the login was verifying", async () => {
    const { auth } = await setup("secret");
    const get = auth.users.get;
    auth.users.get = async (id: string) => {
      const user = await get(id);
      await auth.users.upsert({ ...user!, disabled: true });
      return user;
    };

    await loginUser(auth, { userId: "staff", password: "secret" }, new Date("2026-12-20T00:00:00.000Z"));

    const stored = await auth.users.get("staff");
    expect(stored?.disabled).toBe(true);
    expect(stored?.passwordHash.startsWith("argon2id$")).toBe(true);
  });

  it("does not replace a password changed while the login was verifying", async () => {
    const { auth } = await setup("secret");
    const replacement = await hashPassword("new-secret");
    const get = auth.users.get;
    auth.users.get = async (id: string) => {
      const user = await get(id);
      await auth.users.upsert({ ...user!, passwordHash: replacement });
      return user;
    };

    await loginUser(auth, { userId: "staff", password: "secret" }, new Date("2026-12-20T00:00:00.000Z"));

    expect((await auth.users.get("staff"))?.passwordHash).toBe(replacement);
  });
});
