import {
  emailDomain,
  isAllowedEmailDomain,
  isValidIssuerUrl,
  normalizeEmail,
  pkceChallengeS256,
  validateIdTokenClaims,
} from "../domain/sso";
import { hashSessionToken } from "../domain/session";
import type { User, UserRepository } from "./ports";
export type TenantSsoConfig = {
  tenantId: string;
  issuer: string;
  clientId: string;
  encryptedClientSecret: string;
  allowedDomains: string[];
  required: boolean;
};
export type TenantSsoView = Omit<TenantSsoConfig, "encryptedClientSecret"> & {
  hasClientSecret: boolean;
};
export interface SecretCipher {
  encrypt(plaintext: string): Promise<string>;
  decrypt(ciphertext: string): Promise<string>;
}
export class SsoValidationError extends Error {}
export type OidcProviderMetadata = {
  issuer: string;
  authorizationEndpoint: string;
  tokenEndpoint: string;
  jwksUri: string;
};
export interface OidcClient {
  discover(issuer: string): Promise<OidcProviderMetadata>;
  exchangeCode(input: {
    tokenEndpoint: string;
    code: string;
    redirectUri: string;
    codeVerifier: string;
    clientId: string;
    clientSecret: string;
  }): Promise<{ idToken: string }>;
  verifyIdTokenSignature(input: {
    idToken: string;
    jwksUri: string;
  }): Promise<Record<string, unknown>>;
}
export interface SsoRepository {
  getConfig(tenantId: string): Promise<TenantSsoConfig | undefined>;
  saveConfig(config: TenantSsoConfig): Promise<void>;
  deleteConfig(tenantId: string): Promise<void>;
  findTenantIdsByDomain(domain: string): Promise<string[]>;
  createLoginState(
    stateHash: string,
    state: {
      tenantId: string;
      nonce: string;
      codeVerifier: string;
      expiresAt: string;
    },
  ): Promise<void>;
  takeLoginState(stateHash: string): Promise<
    | {
        tenantId: string;
        nonce: string;
        codeVerifier: string;
        expiresAt: string;
      }
    | undefined
  >;
}
export type SsoDeps = {
  sso: SsoRepository;
  oidc: OidcClient;
  users: {
    get?: UserRepository["get"];
    findByTenantAndEmail?: UserRepository["findByTenantAndEmail"];
  };
  now: () => Date;
  cipher: SecretCipher | null;
  allowLoopbackIssuer?: boolean;
  onError?: (error: unknown) => void;
};
const view = (config: TenantSsoConfig): TenantSsoView => ({
  tenantId: config.tenantId,
  issuer: config.issuer,
  clientId: config.clientId,
  allowedDomains: [...config.allowedDomains],
  required: config.required,
  hasClientSecret: Boolean(config.encryptedClientSecret),
});
export const saveTenantSso = async (
  deps: SsoDeps,
  input: {
    tenantId: string;
    issuer: string;
    clientId: string;
    clientSecret?: string;
    allowedDomains: string[];
    required: boolean;
  },
): Promise<TenantSsoView> => {
  if (!isValidIssuerUrl(input.issuer, deps.allowLoopbackIssuer)) throw new SsoValidationError("Issuer URLが不正です");
  if (!input.clientId.trim()) throw new SsoValidationError("Client IDは必須です");
  if (
    !input.allowedDomains.length ||
    input.allowedDomains.some(
      (domain) => !domain.trim() || domain.includes("@"),
    )
  )
    throw new SsoValidationError("許可ドメインが不正です");
  const domains = input.allowedDomains.map((domain) =>
    domain.trim().toLowerCase(),
  );
  for (const domain of domains)
    if (
      (await deps.sso.findTenantIdsByDomain(domain)).some(
        (id) => id !== input.tenantId,
      )
    )
      throw new SsoValidationError("ドメインは既に別のテナントで使用されています");
  const current = await deps.sso.getConfig(input.tenantId);
  const newSecret = input.clientSecret?.trim();
  if (newSecret && !deps.cipher)
    throw new SsoValidationError("SSOの暗号化鍵が設定されていません");
  if (current && current.issuer !== input.issuer && !newSecret)
    throw new SsoValidationError("発行者を変更する場合はClient secretを入力してください");
  const secret = newSecret
    ? await deps.cipher!.encrypt(newSecret)
    : current?.encryptedClientSecret;
  if (!secret) throw new SsoValidationError("Client secretは必須です");
  const config = {
    tenantId: input.tenantId,
    issuer: input.issuer,
    clientId: input.clientId.trim(),
    encryptedClientSecret: secret,
    allowedDomains: domains,
    required: input.required,
  };
  await deps.sso.saveConfig(config);
  return view(config);
};
export const getTenantSso = async (deps: SsoDeps, tenantId: string) => {
  const config = await deps.sso.getConfig(tenantId);
  return config ? view(config) : undefined;
};
export const deleteTenantSso = (deps: SsoDeps, tenantId: string) =>
  deps.sso.deleteConfig(tenantId);
export const startSsoLogin = async (
  deps: SsoDeps,
  input: {
    email: string;
    redirectUri: string;
    stateToken: string;
    nonceToken: string;
    codeVerifier: string;
  },
): Promise<{ redirectUrl: string } | null> => {
  const domain = emailDomain(input.email);
  if (!domain) return null;
  const tenantIds = await deps.sso.findTenantIdsByDomain(domain);
  if (tenantIds.length !== 1) return null;
  const config = await deps.sso.getConfig(tenantIds[0]);
  if (!config) return null;
  const metadata = await deps.oidc.discover(config.issuer);
  await deps.sso.createLoginState(await hashSessionToken(input.stateToken), {
    tenantId: config.tenantId,
    nonce: input.nonceToken,
    codeVerifier: input.codeVerifier,
    expiresAt: new Date(deps.now().getTime() + 600000).toISOString(),
  });
  const url = new URL(metadata.authorizationEndpoint);
  const params = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: input.redirectUri,
    response_type: "code",
    scope: "openid email",
    state: input.stateToken,
    nonce: input.nonceToken,
    code_challenge: await pkceChallengeS256(input.codeVerifier),
    code_challenge_method: "S256",
  });
  url.search = params.toString();
  return { redirectUrl: url.toString() };
};
export const completeSsoLogin = async (
  deps: SsoDeps,
  input: { code: string; state: string; redirectUri: string },
): Promise<
  | { kind: "ok"; user: User }
  | {
      kind: "failed";
      reason:
        | "state"
        | "expired"
        | "token"
        | "claims"
        | "domain"
        | "no-user"
        | "user-disabled";
    }
> => {
  let state: Awaited<ReturnType<SsoRepository["takeLoginState"]>>;
  try {
    state = await deps.sso.takeLoginState(await hashSessionToken(input.state));
  } catch {
    deps.onError?.(new Error("SSO login failed"));
    return { kind: "failed", reason: "token" };
  }
  if (!state) return { kind: "failed", reason: "state" };
  if (new Date(state.expiresAt).getTime() <= deps.now().getTime())
    return { kind: "failed", reason: "expired" };
  let config: Awaited<ReturnType<SsoRepository["getConfig"]>>;
  try {
    config = await deps.sso.getConfig(state.tenantId);
  } catch {
    deps.onError?.(new Error("SSO login failed"));
    return { kind: "failed", reason: "token" };
  }
  if (!config) return { kind: "failed", reason: "state" };
  try {
    const metadata = await deps.oidc.discover(config.issuer);
    const exchanged = await deps.oidc.exchangeCode({
      tokenEndpoint: metadata.tokenEndpoint,
      code: input.code,
      redirectUri: input.redirectUri,
      codeVerifier: state.codeVerifier,
      clientId: config.clientId,
      clientSecret: await deps.cipher!.decrypt(config.encryptedClientSecret),
    });
    const claims = await deps.oidc.verifyIdTokenSignature({
      idToken: exchanged.idToken,
      jwksUri: metadata.jwksUri,
    });
    const validated = validateIdTokenClaims(claims, {
      issuer: config.issuer,
      clientId: config.clientId,
      nonce: state.nonce,
      nowSeconds: Math.floor(deps.now().getTime() / 1000),
    });
    if (!validated.ok) return { kind: "failed", reason: "claims" };
    if (!isAllowedEmailDomain(validated.email, config.allowedDomains))
      return { kind: "failed", reason: "domain" };
    const users =
      (await deps.users.findByTenantAndEmail?.(
        config.tenantId,
        normalizeEmail(validated.email),
      )) ?? [];
    if (users.length === 0) return { kind: "failed", reason: "no-user" };
    if (users.length !== 1 || users[0].disabled)
      return { kind: "failed", reason: "user-disabled" };
    if (users[0].roleId === "super-admin") return { kind: "failed", reason: "no-user" };
    return { kind: "ok", user: users[0] };
  } catch {
    deps.onError?.(new Error("SSO login failed"));
    return { kind: "failed", reason: "token" };
  }
};
