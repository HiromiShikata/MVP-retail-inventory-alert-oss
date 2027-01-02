import { D1Deps } from "./adapter/d1";
import { D1AuthDeps } from "./adapter/d1/auth";
import type { AuthDeps } from "./usecases/ports";
import { D1SsoRepository } from "./adapter/d1/sso";
import { FetchOidcClient } from "./adapter/oidc/FetchOidcClient";
import type { MailSender } from "./usecases/mailSender";
import type { RateLimitBinding } from "./adapter/http/rateLimit";
import { AmazonSesMailSender } from "./adapter/mail/amazonSesMailSender";
import { AesGcmSecretCipher } from "./adapter/crypto/AesGcmSecretCipher";

export type Env = { DB: D1Database; LOGIN_IP_USER_LIMITER?: RateLimitBinding; LOGIN_IP_LIMITER?: RateLimitBinding; TWO_FACTOR_PASSWORD_LIMITER?: RateLimitBinding; RATE_LIMITS_DISABLED_FOR_LOCAL_DEVELOPMENT?: string; SSO_LOOPBACK_ISSUER_ALLOWED_FOR_LOCAL_DEVELOPMENT?: string; SSO_SECRET_ENCRYPTION_KEY?: string; ASSETS: { fetch: (request: Request) => Promise<Response> }; TIME_POINT_ENABLED?: string; IMPORT_PURCHASE_ENABLED?: string; DEMAND_FORECAST_ENABLED?: string; SAAS_ENABLED?: string; TENANT_DATA_DELETION_ENABLED?: string; DATAFORSEO_LOGIN?: string; DATAFORSEO_PASSWORD?: string; OPERATOR_NOTICE_EMAIL?: string; NOTICE_MAIL_FROM?: string; AWS_SES_ACCESS_KEY_ID?: string; AWS_SES_SECRET_ACCESS_KEY?: string };

export const createMailSender = (env: Env): MailSender =>
  env.AWS_SES_ACCESS_KEY_ID && env.AWS_SES_SECRET_ACCESS_KEY && env.NOTICE_MAIL_FROM
    ? new AmazonSesMailSender({ accessKeyId: env.AWS_SES_ACCESS_KEY_ID, secretAccessKey: env.AWS_SES_SECRET_ACCESS_KEY, fromAddress: env.NOTICE_MAIL_FROM })
    : { send: async () => ({ ok: false, reason: "not_configured" }) };
export const createDeps = (env: Env, tenantId = "T-SAMPLE") => new D1Deps(env.DB, tenantId, env.DEMAND_FORECAST_ENABLED === "true");
export const createAuthDeps = (env: Env): AuthDeps => new D1AuthDeps(env.DB);

export const createSsoDeps = (env: Env) => ({
  sso: new D1SsoRepository(env.DB),
  oidc: new FetchOidcClient({ allowLoopback: env.SSO_LOOPBACK_ISSUER_ALLOWED_FOR_LOCAL_DEVELOPMENT === "true" }),
  secretCipher: (() => {
    if (!env.SSO_SECRET_ENCRYPTION_KEY) return null;
    try {
      return new AesGcmSecretCipher(env.SSO_SECRET_ENCRYPTION_KEY);
    } catch {
      return null;
    }
  })(),
  ssoAllowLoopbackIssuer: env.SSO_LOOPBACK_ISSUER_ALLOWED_FOR_LOCAL_DEVELOPMENT === "true",
});
