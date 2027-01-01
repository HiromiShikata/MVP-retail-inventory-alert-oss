import { describe, expect, it } from "vitest";
import { AesGcmSecretCipher } from "./AesGcmSecretCipher";

const key = btoa(String.fromCharCode(...new Uint8Array(32)));

describe("AesGcmSecretCipher", () => {
  it("encrypts with the versioned format and decrypts the plaintext", async () => {
    const cipher = new AesGcmSecretCipher(key);

    const ciphertext = await cipher.encrypt("provider-secret");

    expect(ciphertext).toMatch(/^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
    expect(ciphertext).not.toContain("provider-secret");
    await expect(cipher.decrypt(ciphertext)).resolves.toBe("provider-secret");
  });

  it("uses a fresh IV for each encryption and rejects a different key", async () => {
    const cipher = new AesGcmSecretCipher(key);
    const other = new AesGcmSecretCipher(
      btoa(String.fromCharCode(...new Uint8Array(32).fill(1))),
    );

    const first = await cipher.encrypt("provider-secret");
    const second = await cipher.encrypt("provider-secret");

    expect(first).not.toBe(second);
    await expect(other.decrypt(first)).rejects.toThrowError();
  });

  it("rejects keys that are not exactly 32 bytes of standard base64", () => {
    expect(() => new AesGcmSecretCipher(btoa("short"))).toThrowError();
  });
});
