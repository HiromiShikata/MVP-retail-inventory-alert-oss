import type { SecretCipher } from "../../usecases/sso";

const decodeBase64 = (value: string): Uint8Array => {
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(value)) throw new Error("Invalid key");
  const decoded = atob(value);
  return Uint8Array.from(decoded, (character) => character.charCodeAt(0));
};
const encodeBase64Url = (value: Uint8Array): string =>
  btoa(String.fromCharCode(...value))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
const decodeBase64Url = (value: string): Uint8Array => {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(
    atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4)),
    (character) => character.charCodeAt(0),
  );
};

export class AesGcmSecretCipher implements SecretCipher {
  private readonly key: Promise<CryptoKey>;

  constructor(base64Key: string) {
    const rawKey = decodeBase64(base64Key);
    if (rawKey.byteLength !== 32) throw new Error("SSO encryption key must be 32 bytes");
    this.key = crypto.subtle.importKey("raw", rawKey as unknown as BufferSource, "AES-GCM", false, ["encrypt", "decrypt"]);
  }

  async encrypt(plaintext: string): Promise<string> {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encrypted = new Uint8Array(
      await crypto.subtle.encrypt(
        { name: "AES-GCM", iv },
        await this.key,
        new TextEncoder().encode(plaintext),
      ),
    );
    return `v1.${encodeBase64Url(iv)}.${encodeBase64Url(encrypted)}`;
  }

  async decrypt(ciphertext: string): Promise<string> {
    const parts = ciphertext.split(".");
    if (parts.length !== 3 || parts[0] !== "v1") throw new Error("Invalid ciphertext");
    const plaintext = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: decodeBase64Url(parts[1]) as unknown as BufferSource },
      await this.key,
      decodeBase64Url(parts[2]) as unknown as BufferSource,
    );
    return new TextDecoder().decode(plaintext);
  }
}
