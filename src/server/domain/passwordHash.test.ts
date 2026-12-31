/** @vitest-environment node */
import { describe, expect, it } from "vitest";
import { hashPassword, verifyPassword } from "./passwordHash";

describe("password hashing", () => {
  it("uses the required PBKDF2 format and parameters", async () => {
    const storedHash = await hashPassword("correct horse battery staple");
    const parts = storedHash.split("$");
    expect(parts[0]).toBe("pbkdf2-sha256");
    expect(parts[1]).toBe("100000");
    expect(parts[2]).toMatch(/^[A-Za-z0-9+/]+={0,2}$/);
    expect(parts[3]).toMatch(/^[A-Za-z0-9+/]+={0,2}$/);
    expect(Uint8Array.from(atob(parts[2]), (character) => character.charCodeAt(0))).toHaveLength(16);
  });

  it("uses a random salt and verifies only the original password", async () => {
    const first = await hashPassword("same password");
    const second = await hashPassword("same password");
    expect(second).not.toBe(first);
    expect(await verifyPassword("same password", first)).toBe(true);
    expect(await verifyPassword("different password", first)).toBe(false);
  });

  it("returns false for every malformed stored hash without throwing", async () => {
    const malformedHashes = ["", "pbkdf2-sha256", "pbkdf2-sha256$100000$bad", "sha256$100000$YWJj$YWJj", "pbkdf2-sha256$not-a-number$YWJj$YWJj"];
    for (const malformedHash of malformedHashes) {
      await expect(verifyPassword("password", malformedHash)).resolves.toBe(false);
    }
  });
});
