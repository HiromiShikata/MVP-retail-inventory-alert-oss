import type { RateLimitBinding } from "./adapter/http/rateLimit";
import { D1Deps, SAMPLE_TENANT_ID } from "./adapter/d1";
import { D1AuthDeps } from "./adapter/d1/auth";
import type { AuthDeps } from "./usecases/ports";
export type Env = { DB: D1Database; LOGIN_IP_USER_LIMITER?: RateLimitBinding; LOGIN_IP_LIMITER?: RateLimitBinding; TWO_FACTOR_PASSWORD_LIMITER?: RateLimitBinding; RATE_LIMITS_DISABLED_FOR_LOCAL_DEVELOPMENT?: string; ASSETS: { fetch: (request: Request) => Promise<Response> }; TIME_POINT_ENABLED?: string; IMPORT_PURCHASE_ENABLED?: string; SAAS_ENABLED?: string; TENANT_DATA_DELETION_ENABLED?: string };
export const createDeps = (env: Env, tenantId = SAMPLE_TENANT_ID) => new D1Deps(env.DB, tenantId);
export const createAuthDeps = (env: Env): AuthDeps => new D1AuthDeps(env.DB);
