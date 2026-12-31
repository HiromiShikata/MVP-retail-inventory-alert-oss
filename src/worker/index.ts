import { createAuthDeps, createDeps, type Env } from "../server/composition";
import { isTimePointFeatureEnabled } from "../server/domain/timePointFeature";
import { isImportPurchaseFeatureEnabled } from "../server/domain/importPurchaseFeature";
import { isSaasFeatureEnabled } from "../server/domain/saasFeature";
import { handleRequest } from "./handler";
import { D1TenantData } from "../server/adapter/d1/tenantData";
import { handleScheduledTenantDataDeletion } from "./scheduled";
export default { fetch: (request: Request, env: Env) => handleRequest(request, { auth: createAuthDeps(env), depsForTenant: tenantId => createDeps(env, tenantId), assets: env.ASSETS, rateLimits: { loginIpUser: env.LOGIN_IP_USER_LIMITER, loginIp: env.LOGIN_IP_LIMITER, twoFactorPassword: env.TWO_FACTOR_PASSWORD_LIMITER, disabledForLocalDevelopment: env.RATE_LIMITS_DISABLED_FOR_LOCAL_DEVELOPMENT === "true" }, timePointEnabled: isTimePointFeatureEnabled(env.TIME_POINT_ENABLED), importPurchaseEnabled: isImportPurchaseFeatureEnabled(env.IMPORT_PURCHASE_ENABLED), saasEnabled: isSaasFeatureEnabled(env.SAAS_ENABLED), tenantDataExport: new D1TenantData(env.DB), now: () => new Date() }), scheduled: (event: { scheduledTime: number }, env: Env) => handleScheduledTenantDataDeletion(env, new Date(event.scheduledTime)) };
