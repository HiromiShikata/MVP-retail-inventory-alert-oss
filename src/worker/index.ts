import { createAuthDeps, createDeps, createMailSender, type Env } from "../server/composition";
import { D1GoogleTrendsFetchRepository } from "../server/adapter/d1/googleTrendsDailyFetch";
import { sendGoogleTrendsDailyFailureNotice } from "../server/usecases/googleTrendsFailureNotice";
import { isTimePointFeatureEnabled } from "../server/domain/timePointFeature";
import { isImportPurchaseFeatureEnabled } from "../server/domain/importPurchaseFeature";
import { isDemandForecastFeatureEnabled } from "../server/domain/demandForecastFeature";
import { isSaasFeatureEnabled } from "../server/domain/saasFeature";
import { handleRequest } from "./handler";
import { D1TenantData } from "../server/adapter/d1/tenantData";
import { handleScheduledTenantDataDeletion } from "./scheduled";
import { runGoogleTrendsDailyPost, runGoogleTrendsDailyReceive } from "../server/usecases/googleTrendsDailyFetch";
import type { ScheduledController } from "@cloudflare/workers-types";
import { createBillingHttpDeps } from "../server/adapter/http/billing";

export default {
  fetch: (request: Request, env: Env) => handleRequest(request, { auth: createAuthDeps(env), depsForTenant: tenantId => createDeps(env, tenantId), assets: env.ASSETS, timePointEnabled: isTimePointFeatureEnabled(env.TIME_POINT_ENABLED), importPurchaseEnabled: isImportPurchaseFeatureEnabled(env.IMPORT_PURCHASE_ENABLED), demandForecastEnabled: isDemandForecastFeatureEnabled(env.DEMAND_FORECAST_ENABLED ?? null), saasEnabled: isSaasFeatureEnabled(env.SAAS_ENABLED), billing: isSaasFeatureEnabled(env.SAAS_ENABLED) ? createBillingHttpDeps(env) : undefined, tenantDataExport: new D1TenantData(env.DB), rateLimits: { loginIpUser: env.LOGIN_IP_USER_LIMITER, loginIp: env.LOGIN_IP_LIMITER, twoFactorPassword: env.TWO_FACTOR_PASSWORD_LIMITER }, now: () => new Date() }),
  scheduled: async (controller: ScheduledController & { scheduledTime: number }, env: Env) => {
    const deps = { db: env.DB, fetch, login: env.DATAFORSEO_LOGIN, password: env.DATAFORSEO_PASSWORD };
    const now = new Date(controller.scheduledTime);
    if (controller.cron === "0 3 * * *") return runGoogleTrendsDailyPost(deps, now);
    if (controller.cron === "0 4 * * *") {
      await runGoogleTrendsDailyReceive(deps, now);
      if (env.DATAFORSEO_LOGIN && env.DATAFORSEO_PASSWORD)
        await sendGoogleTrendsDailyFailureNotice(
          { repository: new D1GoogleTrendsFetchRepository(env.DB), mailSender: createMailSender(env), to: env.OPERATOR_NOTICE_EMAIL },
          now,
        );
      return;
    }
    return handleScheduledTenantDataDeletion(env, now);
  },
};
