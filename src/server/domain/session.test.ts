/** @vitest-environment node */
import { describe, expect, it } from "vitest";
import { createSessionToken, hashSessionToken, SESSION_COOKIE_NAME, SESSION_LIFETIME_SECONDS } from "./session";

describe("session tokens", () => {
  it("defines the session cookie and lifetime contract", () => {
    expect(SESSION_COOKIE_NAME).toBe("session");
    expect(SESSION_LIFETIME_SECONDS).toBe(604800);
  });

  it("creates distinct 32-byte base64url tokens", () => {
    const first = createSessionToken();
    const second = createSessionToken();
    expect(first).not.toBe(second);
    expect(first).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(second).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(first.replace(/-/g, "+").replace(/_/g, "/").length).toBeGreaterThanOrEqual(43);
  });

  it("hashes a token as lowercase SHA-256 hexadecimal", async () => {
    const hash = await hashSessionToken("session-token");
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).toBe("c101e911469c969171040b50d70543313cf968fdef5bacc780776f8fb399ab36");
  });
});
