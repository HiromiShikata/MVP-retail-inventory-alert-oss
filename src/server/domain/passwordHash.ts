import { argon2idAsync } from "@noble/hashes/argon2.js";

const encoder = new TextEncoder();
const BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;
const ARGON2_PATTERN = /^argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+={0,2})\$([A-Za-z0-9+/]+={0,2})$/;
const CURRENT_MEMORY_KIB = 19456;
const CURRENT_ITERATIONS = 2;
const CURRENT_PARALLELISM = 1;
const CURRENT_PREFIX = `argon2id$v=19$m=${CURRENT_MEMORY_KIB},t=${CURRENT_ITERATIONS},p=${CURRENT_PARALLELISM}`;
const MAX_MEMORY_KIB = 65536;
const MAX_ITERATIONS = 10;
const MAX_PARALLELISM = 4;
const SALT_BYTES = 16;
const HASH_BYTES = 32;

const base64Encode = (value: Uint8Array): string => btoa(String.fromCharCode(...value));
const base64Decode = (value: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(value), character => character.charCodeAt(0));

const constantTimeEqual = (actual: Uint8Array, expected: Uint8Array): boolean => {
  let difference = actual.length ^ expected.length;
  for (let index = 0; index < actual.length; index += 1) difference |= actual[index] ^ expected[index];
  return difference === 0;
};

export const hashPassword = async (password: string): Promise<string> => {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const hash = await argon2idAsync(encoder.encode(password), salt, { m: CURRENT_MEMORY_KIB, t: CURRENT_ITERATIONS, p: CURRENT_PARALLELISM, dkLen: HASH_BYTES });
  return `${CURRENT_PREFIX}$${base64Encode(salt)}$${base64Encode(hash)}`;
};

// A stored hash needs rehashing when it is not an Argon2id hash with the current parameters (for example a legacy PBKDF2 hash).
export const passwordHashNeedsUpgrade = (storedHash: string): boolean => !storedHash.startsWith(`${CURRENT_PREFIX}$`);

const verifyArgon2id = async (password: string, storedHash: string): Promise<boolean> => {
  const match = ARGON2_PATTERN.exec(storedHash);
  if (!match) return false;
  const memoryKiB = Number(match[1]);
  const iterations = Number(match[2]);
  const parallelism = Number(match[3]);
  if (memoryKiB < 8 * parallelism || memoryKiB > MAX_MEMORY_KIB || iterations < 1 || iterations > MAX_ITERATIONS || parallelism < 1 || parallelism > MAX_PARALLELISM) return false;
  const salt = base64Decode(match[4]);
  const expected = base64Decode(match[5]);
  if (salt.length !== SALT_BYTES || expected.length !== HASH_BYTES) return false;
  const actual = await argon2idAsync(encoder.encode(password), salt, { m: memoryKiB, t: iterations, p: parallelism, dkLen: HASH_BYTES });
  return constantTimeEqual(actual, expected);
};

const verifyLegacyPbkdf2 = async (password: string, storedHash: string): Promise<boolean> => {
  const parts = storedHash.split("$");
  if (parts.length !== 4 || parts[0] !== "pbkdf2-sha256" || parts[1] !== "100000" || !BASE64_PATTERN.test(parts[2]) || !BASE64_PATTERN.test(parts[3])) return false;
  const salt = base64Decode(parts[2]);
  const expected = base64Decode(parts[3]);
  if (salt.length !== SALT_BYTES || expected.length !== 32) return false;
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: 100000, hash: "SHA-256" }, key, 256));
  return constantTimeEqual(bits, expected);
};

export const verifyPassword = async (password: string, storedHash: string): Promise<boolean> => {
  try {
    if (storedHash.startsWith("argon2id$")) return await verifyArgon2id(password, storedHash);
    if (storedHash.startsWith("pbkdf2-sha256$")) return await verifyLegacyPbkdf2(password, storedHash);
    return false;
  } catch {
    return false;
  }
};
