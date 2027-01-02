import { isValidIssuerUrl } from "../../domain/sso";
import type { OidcClient, OidcProviderMetadata } from "../../usecases/sso";
const decode = (value: string) =>
  Uint8Array.from(
    (() => {
      const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
      return atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4));
    })(),
    (char) => char.charCodeAt(0),
  );
export class FetchOidcClient implements OidcClient {
  private readonly fetcher: typeof fetch;
  private readonly allowLoopback: boolean;
  constructor(options: { fetch?: typeof fetch; allowLoopback?: boolean } = {}) {
    this.fetcher = options.fetch ?? globalThis.fetch.bind(globalThis);
    this.allowLoopback = options.allowLoopback === true;
  }
  private validateEndpoint(endpoint: string): void {
    const url = new URL(endpoint);
    const issuer = `${url.origin}${url.pathname}`.replace(/\/+$/, "") || url.origin;
    if (!isValidIssuerUrl(issuer, this.allowLoopback) || url.hash)
      throw new Error("OIDC endpoint is invalid");
  }
  async discover(issuer: string): Promise<OidcProviderMetadata> {
    if (!isValidIssuerUrl(issuer, this.allowLoopback))
      throw new Error("OIDC issuer is invalid");
    const response = await this.fetcher(
      `${issuer.replace(/\/+$/, "")}/.well-known/openid-configuration`,
      { redirect: "manual" },
    );
    if (!response.ok) throw new Error("OIDC discovery failed");
    const document = (await response.json()) as Record<string, unknown>;
    if (
      document.issuer !== issuer ||
      typeof document.authorization_endpoint !== "string" ||
      typeof document.token_endpoint !== "string" ||
      typeof document.jwks_uri !== "string"
    )
      throw new Error("OIDC discovery response is invalid");
    this.validateEndpoint(document.authorization_endpoint);
    this.validateEndpoint(document.token_endpoint);
    this.validateEndpoint(document.jwks_uri);
    return {
      issuer,
      authorizationEndpoint: document.authorization_endpoint,
      tokenEndpoint: document.token_endpoint,
      jwksUri: document.jwks_uri,
    };
  }
  async exchangeCode(input: {
    tokenEndpoint: string;
    code: string;
    redirectUri: string;
    codeVerifier: string;
    clientId: string;
    clientSecret: string;
  }) {
    const body = new URLSearchParams({
      grant_type: "authorization_code",
      code: input.code,
      redirect_uri: input.redirectUri,
      client_id: input.clientId,
      client_secret: input.clientSecret,
      code_verifier: input.codeVerifier,
    });
    const response = await this.fetcher(input.tokenEndpoint, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body,
      redirect: "manual",
    });
    if (!response.ok) throw new Error("OIDC token exchange failed");
    const value = (await response.json()) as Record<string, unknown>;
    if (typeof value.id_token !== "string")
      throw new Error("OIDC token response is invalid");
    return { idToken: value.id_token };
  }
  async verifyIdTokenSignature(input: { idToken: string; jwksUri: string }) {
    this.validateEndpoint(input.jwksUri);
    const parts = input.idToken.split(".");
    if (parts.length !== 3) throw new Error("OIDC token is invalid");
    const header = JSON.parse(new TextDecoder().decode(decode(parts[0]))) as {
      alg?: string;
      kid?: string;
    };
    if (header.alg !== "RS256") throw new Error("OIDC algorithm is invalid");
    const payload = JSON.parse(
      new TextDecoder().decode(decode(parts[1])),
    ) as Record<string, unknown>;
    const signature = decode(parts[2]);
    const response = await this.fetcher(input.jwksUri, { redirect: "manual" });
    if (!response.ok) throw new Error("OIDC JWKS request failed");
    const jwks = (await response.json()) as {
      keys?: Array<JsonWebKey & { kid?: string; kty?: string }>;
    };
    const candidates = (jwks.keys ?? []).filter((key) =>
      header.kid ? key.kid === header.kid : key.kty === "RSA",
    );
    if (candidates.length !== 1) throw new Error("OIDC signing key is invalid");
    const key = await crypto.subtle.importKey(
      "jwk",
      candidates[0],
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"],
    );
    const valid = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      key,
      signature,
      new TextEncoder().encode(`${parts[0]}.${parts[1]}`),
    );
    if (!valid) throw new Error("OIDC signature is invalid");
    return payload;
  }
}
