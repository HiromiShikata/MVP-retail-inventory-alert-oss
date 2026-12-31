const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const TOTP_STEP_SECONDS = 30;
const TOTP_SECRET_BYTES = 20;
const RECOVERY_CODE_ALPHABET = "23456789abcdefghjkmnpqrstuvwxyz";
export const RECOVERY_CODE_COUNT = 10;

export const encodeBase32 = (bytes: Uint8Array): string => {
  let bits = 0;
  let value = 0;
  let output = "";
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return output;
};

export const decodeBase32 = (text: string): Uint8Array<ArrayBuffer> => {
  const output: number[] = [];
  let bits = 0;
  let value = 0;
  for (const character of text.replace(/=+$/, "").toUpperCase()) {
    const index = BASE32_ALPHABET.indexOf(character);
    if (index < 0) throw new Error("不正な秘密鍵です");
    value = (value << 5) | index;
    bits += 5;
    if (bits >= 8) {
      output.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Uint8Array.from(output);
};

export const createTotpSecret = (): string =>
  encodeBase32(crypto.getRandomValues(new Uint8Array(TOTP_SECRET_BYTES)));

const counterBytes = (counter: number): Uint8Array<ArrayBuffer> => {
  const bytes = new Uint8Array(8);
  let remaining = counter;
  for (let index = 7; index >= 0; index -= 1) {
    bytes[index] = remaining % 256;
    remaining = Math.floor(remaining / 256);
  }
  return bytes;
};

export const totpCodeAtCounter = async (
  secretBase32: string,
  counter: number,
  digits: number = 6,
): Promise<string> => {
  const key = await crypto.subtle.importKey(
    "raw",
    decodeBase32(secretBase32),
    { name: "HMAC", hash: "SHA-1" },
    false,
    ["sign"],
  );
  const mac = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, counterBytes(counter)),
  );
  const offset = mac[mac.length - 1] & 15;
  const binary =
    ((mac[offset] & 127) << 24) |
    (mac[offset + 1] << 16) |
    (mac[offset + 2] << 8) |
    mac[offset + 3];
  return String(binary % 10 ** digits).padStart(digits, "0");
};

export const totpCounterAt = (epochMilliseconds: number): number =>
  Math.floor(epochMilliseconds / 1000 / TOTP_STEP_SECONDS);

/**
 * Returns the counter (time step) that matched the code within the window,
 * or null. The caller stores the returned counter to reject replays.
 */
export const verifyTotpCode = async (input: {
  secretBase32: string;
  code: string;
  epochMilliseconds: number;
  afterCounter: number | null;
  window?: number;
}): Promise<number | null> => {
  if (!/^\d{6}$/.test(input.code)) return null;
  const current = totpCounterAt(input.epochMilliseconds);
  const window = input.window ?? 1;
  for (let delta = -window; delta <= window; delta += 1) {
    const counter = current + delta;
    if (input.afterCounter !== null && counter <= input.afterCounter) continue;
    if ((await totpCodeAtCounter(input.secretBase32, counter)) === input.code)
      return counter;
  }
  return null;
};

export const buildTotpOtpauthUri = (input: {
  issuer: string;
  accountName: string;
  secretBase32: string;
}): string => {
  const label = encodeURIComponent(`${input.issuer}:${input.accountName}`);
  const issuer = encodeURIComponent(input.issuer);
  return `otpauth://totp/${label}?secret=${input.secretBase32}&issuer=${issuer}&algorithm=SHA1&digits=6&period=${TOTP_STEP_SECONDS}`;
};

export const createRecoveryCodes = (): string[] =>
  Array.from({ length: RECOVERY_CODE_COUNT }, () => {
    const bytes = crypto.getRandomValues(new Uint8Array(8));
    const characters = Array.from(
      bytes,
      (byte) => RECOVERY_CODE_ALPHABET[byte % RECOVERY_CODE_ALPHABET.length],
    ).join("");
    return `${characters.slice(0, 4)}-${characters.slice(4, 8)}`;
  });

export const normalizeRecoveryCode = (input: string): string =>
  input.trim().toLowerCase().replace(/\s+/g, "");
