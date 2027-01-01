import {
  SESSION_COOKIE_NAME,
  SESSION_LIFETIME_SECONDS,
} from "../server/domain/session";
import {
  findSessionUserDetails,
  loginUser,
  logoutSession,
  verifyLoginCredentials,
} from "../server/usecases/auth";
import type { AuthDeps, Deps } from "../server/usecases/ports";
import { handleApi } from "../server/adapter/http/router";
import { allowLoginAttempt, RateLimitUnavailableError, TOO_MANY_ATTEMPTS_MESSAGE, type AuthRateLimits } from "../server/adapter/http/rateLimit";
import { API_BODY_LIMIT_BYTES, LOGIN_BODY_LIMIT_BYTES, PayloadTooLargeError, withBodyLimit } from "../server/adapter/http/requestBody";
import { resolveAccessContext } from "../server/usecases/accessContext";
import {
  handleTwoFactorLogin,
  handleTwoFactorChallenge,
  handleTwoFactorAccountApi,
  handleTwoFactorTenantApi,
  MissingTwoFactorDependencyError,
  isSsoRequiredForUser,
  SSO_REQUIRED_ERROR,
} from "../server/adapter/http/twoFactor";
import { createSessionToken, hashSessionToken } from "../server/domain/session";
import { scopeDeps } from "../server/adapter/http/scopedDeps";
import { ForbiddenError } from "../server/domain/errors";
import { overviewForAccess, overviewForAccessAt } from "../server/usecases/overview";
import { rebuildPurchaseCostsFromImports } from "../server/usecases/purchaseCosts";
import { handleUsersApi } from "../server/adapter/http/users";
import { handleRolesApi } from "../server/adapter/http/roles";
import type { UserAdminDeps } from "../server/usecases/users";
import { parseAsOf } from "../server/domain/asOf";
import { withoutDisabledTimePoint } from "../server/domain/timePointFeature";
import { listAuditLogs } from "../server/usecases/auditLogs";
import { exportTenantData, type TenantDataExportPort } from "../server/usecases/tenantDataExport";
import { handleSsoRequest } from "../server/adapter/http/sso";
import type { OidcClient, SsoRepository } from "../server/usecases/sso";
import type { SecretCipher } from "../server/usecases/sso";

type ApiHandler = (request: Request) => Promise<Response>;
type HandlerContext = {
  auth: AuthDeps;
  api?: Deps | ApiHandler;
  depsForTenant?: (tenantId: string) => Deps;
  assets: { fetch: (request: Request) => Promise<Response> };
  timePointEnabled?: boolean;
  importPurchaseEnabled?: boolean;
  demandForecastEnabled?: boolean;
  saasEnabled?: boolean;
  tenantDataExport?: TenantDataExportPort;
  sso?: SsoRepository;
  oidc?: OidcClient;
  secretCipher?: SecretCipher | null;
  ssoAllowLoopbackIssuer?: boolean;
  now: () => Date;
  rateLimits?: AuthRateLimits;
  logApiError?: (entry: ApiErrorLogEntry) => void;
};
export type ApiErrorLogEntry = {
  level: "error";
  method: string;
  path: string;
  at: string;
  message: string;
  stack: string | null;
};
const logApiErrorToConsole = (entry: ApiErrorLogEntry) =>
  console.error(JSON.stringify(entry));
const reportApiError = (
  context: HandlerContext,
  incoming: Request,
  error: unknown,
) =>
  (context.logApiError ?? logApiErrorToConsole)({
    level: "error",
    method: incoming.method,
    path: new URL(incoming.url).pathname,
    at: context.now().toISOString(),
    message: error instanceof Error ? error.message : String(error),
    stack: error instanceof Error ? (error.stack ?? null) : null,
  });
const json = (value: unknown, status = 200, headers: HeadersInit = {}) =>
  new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json;charset=utf-8", ...headers },
  });
const cookieToken = (request: Request): string | null =>
  request.headers
    .get("cookie")
    ?.split(";")
    .map((value) => value.trim())
    .find((value) => value.startsWith(`${SESSION_COOKIE_NAME}=`))
    ?.slice(SESSION_COOKIE_NAME.length + 1) || null;
const sessionCookie = (token: string, maxAge: number): string =>
  `${SESSION_COOKIE_NAME}=${token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${maxAge}`;
const loginSessionToken = async (context: HandlerContext, user: NonNullable<Awaited<ReturnType<AuthDeps["users"]["get"]>>>) => {
  const token = createSessionToken();
  await context.auth.sessions.create(await hashSessionToken(token), { userId: user.id, expiresAt: new Date(context.now().getTime() + SESSION_LIFETIME_SECONDS * 1000).toISOString() });
  if (context.saasEnabled === true) await context.auth.actions?.append("login", user.id, null, null, { tenantId: user.tenantId ?? null, userId: user.id, name: user.displayName });
  return token;
};
const loginSession = async (context: HandlerContext, user: NonNullable<Awaited<ReturnType<AuthDeps["users"]["get"]>>>) => {
  const token = await loginSessionToken(context, user);
  return json({ userId: user.id, displayName: user.displayName }, 200, { "set-cookie": sessionCookie(token, SESSION_LIFETIME_SECONDS) });
};
const loginAttemptUserId = async (request: Request, report: (error: unknown) => void): Promise<string> => {
  try {
    const input = (await request.clone().json()) as { userId?: unknown } | null;
    return typeof input?.userId === "string" ? input.userId : "";
  } catch (error) {
    report(error);
    return "";
  }
};
const numberParam = (value: string | null): number | undefined =>
  value === null ? undefined : Number(value);

const handleApiRequest = async (
  incoming: Request,
  context: HandlerContext,
): Promise<Response> => {
  const path = new URL(incoming.url).pathname;
  const request = withoutDisabledTimePoint(incoming, context.timePointEnabled === true);
  if (path === "/api/auth/login" && request.method === "POST") {
    try {
      const attemptedUserId = await loginAttemptUserId(request, (error) => reportApiError(context, incoming, error));
      if (!(await allowLoginAttempt(context.rateLimits, request, attemptedUserId)))
        return json({ error: TOO_MANY_ATTEMPTS_MESSAGE }, 429);
      const twoFactorResponse = await handleTwoFactorLogin(request.clone(), { auth: context.auth, now: context.now, saasEnabled: context.saasEnabled, sso: context.sso, sessionUser: null, loginSession: (user) => loginSession(context, user), loginSessionToken: (user) => loginSessionToken(context, user), sessionCookie });
      if (twoFactorResponse) return twoFactorResponse;
      const input = (await request.json()) as { userId?: unknown; password?: unknown };
      if (typeof input.userId !== "string" || typeof input.password !== "string" || !input.userId || !input.password)
        return json({ error: "IDとパスワードを入力してください" }, 400);
      const user = await context.auth.users.get(input.userId);
      const authenticatedUser = await verifyLoginCredentials(
        context.auth,
        { userId: input.userId, password: input.password },
        user ?? null,
      );
      if (!authenticatedUser)
        return json({ error: "IDまたはパスワードが正しくありません" }, 401);
      if (await isSsoRequiredForUser(context.sso, authenticatedUser, context.saasEnabled))
        return json({ error: SSO_REQUIRED_ERROR }, 403);
      const result = await loginUser(context.auth, { userId: input.userId, password: input.password }, context.now(), user ?? null, context.saasEnabled === true);
      if (!result || !user) return json({ error: "IDまたはパスワードが正しくありません" }, 401);
      return json({ userId: user.id, displayName: user.displayName }, 200, { "set-cookie": sessionCookie(result.sessionToken, SESSION_LIFETIME_SECONDS) });
    } catch (error) {
      if (error instanceof RateLimitUnavailableError) {
        reportApiError(context, incoming, error);
        return json({ error: "アクセス制限を確認できないため処理できません" }, 503);
      }
      if (error instanceof MissingTwoFactorDependencyError) return json({ error: "サーバーでエラーが発生しました。時間をおいて再度お試しください" }, 500);
      reportApiError(context, incoming, error);
      return context.saasEnabled === true
        ? json({ error: "サーバーでエラーが発生しました。時間をおいて再度お試しください" }, 500)
        : json({ error: "不正なリクエストです" }, 400);
    }
  }
  const token = cookieToken(request);
  const sessionUser = token
    ? await findSessionUserDetails(context.auth, token, context.now())
    : null;
  if (context.sso && context.oidc) {
    const ssoResponse = await handleSsoRequest(request, {
      auth: context.auth,
      sso: context.sso,
      oidc: context.oidc,
      now: context.now,
      saasEnabled: context.saasEnabled,
      sessionUser,
      loginSession: (value) => loginSession(context, value),
      depsForTenant: context.depsForTenant,
      secretCipher: context.secretCipher,
      ssoAllowLoopbackIssuer: context.ssoAllowLoopbackIssuer,
    });
    if (ssoResponse) return ssoResponse;
  }
  try {
    const challengeResponse = await handleTwoFactorChallenge(request, { auth: context.auth, now: context.now, saasEnabled: context.saasEnabled, sso: context.sso, sessionUser: null, loginSession: (user) => loginSession(context, user), loginSessionToken: (user) => loginSessionToken(context, user), sessionCookie, rateLimits: context.rateLimits });
    if (challengeResponse) return challengeResponse;
  } catch (error) {
    if (error instanceof RateLimitUnavailableError) {
      reportApiError(context, incoming, error);
      return json({ error: "アクセス制限を確認できないため処理できません" }, 503);
    }
    if (error instanceof MissingTwoFactorDependencyError) return json({ error: "サーバーでエラーが発生しました。時間をおいて再度お試しください" }, 500);
    reportApiError(context, incoming, error);
    return context.saasEnabled === true
      ? json({ error: "サーバーでエラーが発生しました。時間をおいて再度お試しください" }, 500)
      : json({ error: "不正なリクエストです" }, 400);
  }
  if (path === "/api/auth/logout" && request.method === "POST") {
    if (token) await logoutSession(context.auth, token);
    return json({}, 200, { "set-cookie": sessionCookie("", 0) });
  }
  if (path === "/api/auth/me" && request.method === "GET") {
    if (!sessionUser) return json({ error: "ログインが必要です" }, 401);
    const tenantId = sessionUser.tenantId ?? null;
    const [role, permissions, tenant] = await Promise.all([
      sessionUser.roleId && context.auth.roles
        ? context.auth.roles.get(sessionUser.roleId)
        : Promise.resolve(undefined),
      sessionUser.roleId && context.auth.roles
        ? context.auth.roles.permissionsOf(sessionUser.roleId)
        : Promise.resolve([] as string[]),
      tenantId && context.auth.tenants
        ? context.auth.tenants.get(tenantId)
        : Promise.resolve(undefined),
    ]);
    const timePointEnabled = context.timePointEnabled === true;
    if (!sessionUser.roleId)
      return json({
        userId: sessionUser.id,
        displayName: sessionUser.displayName,
        timePointEnabled,
        importPurchaseEnabled: context.importPurchaseEnabled === true,
        demandForecastEnabled: context.demandForecastEnabled === true,
        ...(context.saasEnabled === true ? { twoFactorAvailable: true, auditLogAvailable: true } : {}),
      });
    return json({
      userId: sessionUser.id,
      displayName: sessionUser.displayName,
      roleId: sessionUser.roleId,
      roleName: role?.name ?? sessionUser.roleId,
      permissions: context.saasEnabled === true ? permissions : permissions.filter((permission) => permission !== "audit-log-viewing"),
      tenantId,
      tenantName: tenant?.name ?? null,
      timePointEnabled,
      importPurchaseEnabled: context.importPurchaseEnabled === true,
      demandForecastEnabled: context.demandForecastEnabled === true,
      ...(context.saasEnabled === true ? { twoFactorAvailable: true, auditLogAvailable: true } : {}),
    });
  }
  if (path === "/api/tenants" && request.method === "GET") {
    if (!sessionUser) return json({ error: "ログインが必要です" }, 401);
    const roleId = sessionUser?.roleId;
    const permissions =
      roleId && context.auth.roles
        ? await context.auth.roles.permissionsOf(roleId)
        : [];
    if (!permissions.includes("tenant-switching"))
      return json({ error: "権限がありません" }, 403);
    return json((await context.auth.tenants?.list?.()) ?? []);
  }
  if (!sessionUser) return json({ error: "ログインが必要です" }, 401);
  if (context.saasEnabled === true && path === "/api/tenant/export" && request.method === "GET") {
    const access = await resolveAccessContext(context.auth, sessionUser, request.headers.get("x-tenant-id"));
    if (!access.tenantId) return json({ error: "テナントを選択してください" }, 400);
    if (access.user.roleId !== "owner") return json({ error: "権限がありません" }, 403);
    if (!context.tenantDataExport) return json({ error: "サーバーでエラーが発生しました" }, 500);
    const result = await exportTenantData(context.tenantDataExport, { tenantId: access.tenantId, roleId: access.user.roleId, now: context.now() });
    if (result.kind === "not-found") return json({ error: "Not found" }, 404);
    if (result.kind === "forbidden") return json({ error: "権限がありません" }, 403);
    return new Response(result.body, { status: 200, headers: { "content-type": "application/json", "content-disposition": `attachment; filename="${result.fileName}"`, "cache-control": "no-store" } });
  }
  try {
    const accountResponse = await handleTwoFactorAccountApi(request, { rateLimit: context.rateLimits?.twoFactorPassword, rateLimitDisabledForLocalDevelopment: context.rateLimits?.disabledForLocalDevelopment, auth: context.auth, now: context.now, saasEnabled: context.saasEnabled, sessionUser, loginSession: (user) => loginSession(context, user), loginSessionToken: (user) => loginSessionToken(context, user), sessionCookie });
    if (accountResponse) return accountResponse;
    const tenantResponse = await handleTwoFactorTenantApi(request, { auth: context.auth, now: context.now, saasEnabled: context.saasEnabled, sessionUser, loginSession: (user) => loginSession(context, user), loginSessionToken: (user) => loginSessionToken(context, user), sessionCookie });
    if (tenantResponse) return tenantResponse;
  } catch (error) {
    if (error instanceof RateLimitUnavailableError) {
      reportApiError(context, incoming, error);
      return json({ error: "アクセス制限を確認できないため処理できません" }, 503);
    }
    if (error instanceof MissingTwoFactorDependencyError) return json({ error: "サーバーでエラーが発生しました。時間をおいて再度お試しください" }, 500);
    reportApiError(context, incoming, error);
    return json({ error: "サーバーでエラーが発生しました" }, 500);
  }
  if (path === "/api/audit-logs" && request.method === "GET" && context.saasEnabled !== true)
    return json({ error: "Not found" }, 404);
  if (typeof context.api === "function") return context.api(request);
  if (!context.depsForTenant && context.api)
    return handleApi(request, context.api, context.now, context.timePointEnabled === true, context.importPurchaseEnabled === true, context.demandForecastEnabled === true);
  try {
    const access = await resolveAccessContext(
      context.auth,
      sessionUser,
      request.headers.get("x-tenant-id"),
    );
    if (!access.tenantId)
      return json({ error: "テナントを選択してください" }, 400);
    const roleAdmin = (context.auth as AuthDeps & { roleAdmin?: import("../server/usecases/roles").RoleAdminDeps }).roleAdmin;
    const userAdmin = (context.auth as AuthDeps & { userAdmin?: UserAdminDeps })
      .userAdmin;
    if (userAdmin) {
      const usersResponse = await handleUsersApi(request, access, { ...userAdmin, roles: userAdmin.roles ?? roleAdmin?.roles, saasEnabled: context.saasEnabled === true });
      if (usersResponse) return usersResponse;
    }
    if (roleAdmin) {
      const rolesResponse = await handleRolesApi(request, access, { ...roleAdmin, saasEnabled: context.saasEnabled === true });
      if (rolesResponse) return rolesResponse;
    }
    if (request.method === "GET" && path === "/api/audit-logs") {
      const query = new URL(request.url).searchParams;
      return json(
        await listAuditLogs(access, context.depsForTenant!(access.tenantId), {
          kind: query.get("kind") ?? undefined,
          actorUserId: query.get("actorUserId") ?? undefined,
          target: query.get("target") ?? undefined,
          from: query.get("from") ?? undefined,
          to: query.get("to") ?? undefined,
          limit: numberParam(query.get("limit")),
          offset: numberParam(query.get("offset")),
        }),
      );
    }
    if (request.method === "GET" && path === "/api/org-units")
      return json(
        (access.orgUnits ?? (await context.auth.orgUnits?.listAll()) ?? []).filter(
          (unit) =>
            unit.tenantId === access.tenantId &&
            (access.user.roleId === "owner" || access.visibleNodeIds.has(unit.id)),
        ),
      );
    const deps = context.depsForTenant!(access.tenantId);
    if (request.method === "GET" && /^\/api\/(alerts|products|dashboard|inventory)(\/|$)/.test(path))
      await rebuildPurchaseCostsFromImports(deps, new Date().toISOString());
    const scoped = scopeDeps(deps, access, context.saasEnabled === true);
    if (request.method === "GET" && path === "/api/overview") {
      const parsedAsOf = parseAsOf(new URL(request.url).searchParams.get("asOf"));
      if (!parsedAsOf.ok) return json({ error: parsedAsOf.message }, 400);
      if (parsedAsOf.asOf)
        return json(
          await overviewForAccessAt(
            scoped,
            access,
            access.orgUnits ?? (await context.auth.orgUnits?.listAll()) ?? [],
            parsedAsOf.asOf,
            context.demandForecastEnabled === true,
          ),
          200,
        );
      return json(
        await overviewForAccess(
          scoped,
          access,
          access.orgUnits ?? (await context.auth.orgUnits?.listAll()) ?? [],
        ),
        200,
      );
    }
    return handleApi(request, scoped, context.now, context.timePointEnabled === true, context.importPurchaseEnabled === true, context.demandForecastEnabled === true);
  } catch (error) {
    if (error instanceof ForbiddenError)
      return json({ error: "権限がありません" }, 403);
    if (
      error instanceof Error &&
      error.message === "テナントを選択してください"
    )
      return json({ error: error.message }, 400);
    if (error instanceof Error && error.message === "Not found")
      return json({ error: error.message }, 404);
    reportApiError(context, incoming, error);
    return json(
      {
        error:
          error instanceof Error
            ? error.message
            : "リクエストを処理できませんでした",
      },
      400,
    );
  }
};

export const handleRequest = async (
  incoming: Request,
  context: HandlerContext,
): Promise<Response> => {
  const path = new URL(incoming.url).pathname;
  if (!path.startsWith("/api/")) return context.assets.fetch(incoming);
  try {
    const bounded = await withBodyLimit(incoming, path === "/api/auth/login" ? LOGIN_BODY_LIMIT_BYTES : API_BODY_LIMIT_BYTES);
    return await handleApiRequest(bounded, context);
  } catch (error) {
    if (error instanceof PayloadTooLargeError)
      return json({ error: "要求の大きさが上限を超えています" }, 413);
    if (error instanceof RateLimitUnavailableError) {
      reportApiError(context, incoming, error);
      return json({ error: "アクセス制限を確認できないため処理できません" }, 503);
    }
    reportApiError(context, incoming, error);
    return json(
      { error: "サーバーでエラーが発生しました。時間をおいて再度お試しください" },
      500,
    );
  }
};
