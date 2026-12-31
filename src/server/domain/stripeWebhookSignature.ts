export const STRIPE_SIGNATURE_TOLERANCE_SECONDS = 300;

const toHex = (buffer: ArrayBuffer): string =>
  [...new Uint8Array(buffer)].map(byte => byte.toString(16).padStart(2, "0")).join("");

const constantTimeEquals = (left: string, right: string): boolean => {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  return difference === 0;
};

const signPayload = async (secret: string, payload: string): Promise<string> => {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return toHex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload)));
};

const parseHeader = (header: string): { timestamp: number; signatures: string[] } | null => {
  let timestamp: number | null = null;
  const signatures: string[] = [];
  for (const part of header.split(",")) {
    const separator = part.indexOf("=");
    if (separator < 0) continue;
    const name = part.slice(0, separator).trim();
    const value = part.slice(separator + 1).trim();
    if (name === "t" && /^\d+$/.test(value)) timestamp = Number(value);
    if (name === "v1") signatures.push(value);
  }
  return timestamp === null || signatures.length === 0 ? null : { timestamp, signatures };
};

export const verifyStripeSignature = async (input: {
  rawBody: string;
  signatureHeader: string | null;
  secret: string;
  nowSeconds: number;
  toleranceSeconds?: number;
}): Promise<boolean> => {
  if (input.signatureHeader === null) return false;
  const parsed = parseHeader(input.signatureHeader);
  if (parsed === null) return false;
  const tolerance = input.toleranceSeconds ?? STRIPE_SIGNATURE_TOLERANCE_SECONDS;
  if (Math.abs(input.nowSeconds - parsed.timestamp) > tolerance) return false;
  const expected = await signPayload(input.secret, `${parsed.timestamp}.${input.rawBody}`);
  return parsed.signatures.some(signature => constantTimeEquals(signature, expected));
};
