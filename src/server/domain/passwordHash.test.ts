/** @vitest-environment node */
import { describe, expect, it } from "vitest";
import { hashPassword, passwordHashNeedsUpgrade, verifyPassword } from "./passwordHash";

const decodeBase64 = (value: string) => Uint8Array.from(atob(value), (character) => character.charCodeAt(0));

const legacyPbkdf2Hash = async (password: string, salt: Uint8Array<ArrayBuffer>) => {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: 100000, hash: "SHA-256" }, key, 256);
  const encode = (value: Uint8Array) => btoa(String.fromCharCode(...value));
  return `pbkdf2-sha256$100000$${encode(salt)}$${encode(new Uint8Array(bits))}`;
};

describe("password hashing", () => {
  it("uses the Argon2id format with the current parameters", async () => {
    const storedHash = await hashPassword("correct horse battery staple");
    const parts = storedHash.split("$");
    expect(parts[0]).toBe("argon2id");
    expect(parts[1]).toBe("v=19");
    expect(parts[2]).toBe("m=19456,t=2,p=1");
    expect(parts[3]).toMatch(/^[A-Za-z0-9+/]+={0,2}$/);
    expect(parts[4]).toMatch(/^[A-Za-z0-9+/]+={0,2}$/);
    expect(decodeBase64(parts[3])).toHaveLength(16);
    expect(decodeBase64(parts[4])).toHaveLength(32);
    expect(passwordHashNeedsUpgrade(storedHash)).toBe(false);
  });

  it("uses a random salt and verifies only the original password", async () => {
    const first = await hashPassword("same password");
    const second = await hashPassword("same password");
    expect(second).not.toBe(first);
    expect(await verifyPassword("same password", first)).toBe(true);
    expect(await verifyPassword("different password", first)).toBe(false);
  });

  it("still verifies a legacy PBKDF2 hash and marks it for upgrade", async () => {
    const legacy = await legacyPbkdf2Hash("legacy password", Uint8Array.from({ length: 16 }, (_, index) => index + 1));
    expect(await verifyPassword("legacy password", legacy)).toBe(true);
    expect(await verifyPassword("wrong password", legacy)).toBe(false);
    expect(passwordHashNeedsUpgrade(legacy)).toBe(true);
  });

  it("returns false for every malformed stored hash without throwing", async () => {
    const malformedHashes = [
      "",
      "pbkdf2-sha256",
      "pbkdf2-sha256$100000$bad",
      "sha256$100000$YWJj$YWJj",
      "pbkdf2-sha256$not-a-number$YWJj$YWJj",
      "argon2id",
      "argon2id$v=19$m=19456,t=2,p=1$YWJj$YWJj",
      "argon2id$v=19$m=1073741824,t=2,p=1$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
    ];
    for (const malformedHash of malformedHashes) {
      await expect(verifyPassword("password", malformedHash)).resolves.toBe(false);
    }
  });
});
