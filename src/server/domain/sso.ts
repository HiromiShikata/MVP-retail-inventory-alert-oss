export const normalizeEmail = (email: string): string =>
  email.trim().toLowerCase();
export const emailDomain = (email: string): string | null => {
  const normalized = normalizeEmail(email);
  const at = normalized.lastIndexOf("@");
  return at < 0 || at === normalized.length - 1
    ? null
    : normalized.slice(at + 1);
};
export const isAllowedEmailDomain = (
  email: string,
  allowedDomains: readonly string[],
): boolean => {
  const domain = emailDomain(email);
  return (
    domain !== null &&
    allowedDomains.some((allowed) => allowed.trim().toLowerCase() === domain)
  );
};
const isPrivateIpv4 = (host: string): boolean => {
  const normalized = host.endsWith(".") ? host.slice(0, -1) : host;
  const parts = normalized.split(".");
  if (parts.length !== 4 || parts.some((part) => !/^\d+$/.test(part)))
    return false;
  const octets = parts.map(Number);
  if (octets.some((octet) => octet < 0 || octet > 255)) return true;
  const [first, second, third] = octets;
  return (
    first === 0 ||
    first === 10 ||
    first === 127 ||
    (first === 100 && second >= 64 && second <= 127) ||
    (first === 169 && second === 254) ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && (second === 0 || second === 168)) ||
    (first === 192 && second === 0 && third === 2) ||
    (first === 198 && (second === 18 || second === 19 || second === 51)) ||
    (first === 203 && second === 0 && third === 113) ||
    first >= 224
  );
};
export const isValidIssuerUrl = (issuer: string, allowLoopback = false): boolean => {
  try {
    const url = new URL(issuer);
    const hostname = url.hostname.toLowerCase().replace(/\.+$/, "");
    const bareHostname = hostname.replace(/^\[|\]$/g, "");
    const isLoopbackHost =
      bareHostname === "localhost" ||
      bareHostname === "127.0.0.1" ||
      bareHostname === "::1";
    if (allowLoopback && isLoopbackHost)
      return (
        (url.protocol === "http:" || url.protocol === "https:") &&
        !url.username &&
        !url.password &&
        !url.search &&
        !url.hash
      );
    return (
      url.protocol === "https:" &&
      Boolean(url.host) &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      !hostname.includes(":") &&
      hostname.includes(".") &&
      !hostname.endsWith(".local") &&
      !hostname.endsWith(".internal") &&
      !hostname.endsWith(".localhost") &&
      !isPrivateIpv4(hostname) &&
      !/^\d+$/.test(hostname)
    );
  } catch {
    return false;
  }
};
const encode = (value: Uint8Array) =>
  btoa(String.fromCharCode(...value))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
export const createPkceVerifier = (): string =>
  encode(crypto.getRandomValues(new Uint8Array(32)));
export const pkceChallengeS256 = async (verifier: string): Promise<string> =>
  encode(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)),
    ),
  );
const isSingleDirectoryEntraIssuer = (issuer: string): boolean =>
  /^https:\/\/login\.microsoftonline\.com\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/v2\.0$/i.test(
    issuer,
  );
export const validateIdTokenClaims = (
  claims: Record<string, unknown>,
  expected: {
    issuer: string;
    clientId: string;
    nonce: string;
    nowSeconds: number;
  },
):
  | { ok: true; email: string }
  | {
      ok: false;
      reason:
        | "issuer"
        | "audience"
        | "expired"
        | "nonce"
        | "email"
        | "email-not-verified";
    } => {
  if (claims.iss !== expected.issuer) return { ok: false, reason: "issuer" };
  const audience =
    typeof claims.aud === "string"
      ? [claims.aud]
      : Array.isArray(claims.aud)
        ? claims.aud
        : [];
  if (!audience.includes(expected.clientId))
    return { ok: false, reason: "audience" };
  if (audience.length > 1 && claims.azp !== expected.clientId)
    return { ok: false, reason: "audience" };
  if (typeof claims.exp !== "number" || claims.exp <= expected.nowSeconds)
    return { ok: false, reason: "expired" };
  if (claims.nonce !== expected.nonce) return { ok: false, reason: "nonce" };
  if (typeof claims.email !== "string" || !claims.email.trim())
    return { ok: false, reason: "email" };
  if (
    claims.email_verified !== true &&
    !(claims.email_verified === undefined && isSingleDirectoryEntraIssuer(expected.issuer))
  )
    return { ok: false, reason: "email-not-verified" };
  return { ok: true, email: normalizeEmail(claims.email) };
};
