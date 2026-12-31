const encoder = new TextEncoder();
const base64Encode = (value: Uint8Array): string => btoa(String.fromCharCode(...value));
const base64Decode = (value: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(value), character => character.charCodeAt(0));

export const hashPassword = async (password: string): Promise<string> => {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: 100000, hash: "SHA-256" }, key, 256);
  return `pbkdf2-sha256$100000$${base64Encode(salt)}$${base64Encode(new Uint8Array(bits))}`;
};

export const verifyPassword = async (password: string, storedHash: string): Promise<boolean> => {
  try {
    const parts = storedHash.split("$");
    if (parts.length !== 4 || parts[0] !== "pbkdf2-sha256" || parts[1] !== "100000" || !/^[A-Za-z0-9+/]+={0,2}$/.test(parts[2]) || !/^[A-Za-z0-9+/]+={0,2}$/.test(parts[3])) return false;
    const salt = base64Decode(parts[2]);
    const expected = base64Decode(parts[3]);
    if (salt.length !== 16 || expected.length !== 32) return false;
    const key = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
    const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: 100000, hash: "SHA-256" }, key, 256));
    let difference = bits.length ^ expected.length;
    for (let index = 0; index < bits.length; index += 1) difference |= bits[index] ^ expected[index];
    return difference === 0;
  } catch {
    return false;
  }
};
