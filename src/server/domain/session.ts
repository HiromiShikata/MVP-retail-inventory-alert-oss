const base64UrlEncode = (value: Uint8Array): string => btoa(String.fromCharCode(...value)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
export const SESSION_COOKIE_NAME = "session";
export const SESSION_LIFETIME_SECONDS = 604800;
export const createSessionToken = (): string => base64UrlEncode(crypto.getRandomValues(new Uint8Array(32)));
export const hashSessionToken = async (token: string): Promise<string> => {
  const bytes = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)));
  return Array.from(bytes, value => value.toString(16).padStart(2, "0")).join("");
};
