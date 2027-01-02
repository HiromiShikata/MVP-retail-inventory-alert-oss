import { OWNER_ROLE_ID, SUPER_ADMIN_ROLE_ID } from "../../domain/role";
import { createPkceVerifier } from "../../domain/sso";
import { createSessionToken } from "../../domain/session";
import {
  completeSsoLogin,
  getTenantSso,
  saveTenantSso,
  deleteTenantSso,
  startSsoLogin,
  SsoValidationError,
} from "../../usecases/sso";
import { RateLimitUnavailableError, allowLoginIpAttempt, TOO_MANY_ATTEMPTS_MESSAGE } from "./rateLimit";
import type { AuthDeps, Deps, User } from "../../usecases/ports";
import type { OidcClient, SsoRepository } from "../../usecases/sso";
import type { SecretCipher } from "../../usecases/sso";
import type { AuthRateLimits } from "./rateLimit";
import { issueLoginChallenge } from "../../usecases/twoFactor";
const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json;charset=utf-8" },
  });
const body = async (request: Request) => {
  try {
    const value = await request.json();
    return value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
};
export type SsoHttpContext = {
  auth: AuthDeps;
  sso: SsoRepository;
  oidc: OidcClient;
  now: () => Date;
  saasEnabled?: boolean;
  sessionUser: User | null;
  loginSession: (user: User) => Promise<Response>;
  depsForTenant?: (tenantId: string) =>
    | Pick<Deps, "actions">
    | { actions: { append: (...values: unknown[]) => Promise<unknown> } };
  secretCipher?: SecretCipher | null;
  ssoAllowLoopbackIssuer?: boolean;
  reportError?: (error: unknown) => void;
  rateLimits?: AuthRateLimits;
};
const cookieValue = (request: Request, name: string): string | null => {
  const cookies = request.headers.get("cookie")?.split(";") ?? [];
  const entry = cookies.find((value) => value.trim().startsWith(`${name}=`));
  return entry ? entry.trim().slice(name.length + 1) : null;
};
const expiredStateCookie = "sso_state=; HttpOnly; Secure; SameSite=Lax; Path=/api/sso; Max-Age=0";
const stateCookie = (state: string) => `sso_state=${state}; HttpOnly; Secure; SameSite=Lax; Path=/api/sso; Max-Age=600`;
export const handleSsoRequest = async (
  request: Request,
  context: SsoHttpContext,
): Promise<Response | null> => {
  const path = new URL(request.url).pathname;
  if (!path.startsWith("/api/sso/") && path !== "/api/tenant-sso") return null;
  if (context.saasEnabled !== true) return json({ error: "Not found" }, 404);
  const deps = {
    sso: context.sso,
    oidc: context.oidc,
    users: context.auth.users,
    now: context.now,
    cipher: context.secretCipher ?? null,
    allowLoopbackIssuer: context.ssoAllowLoopbackIssuer,
    onError: context.reportError,
  };
  if (path === "/api/sso/status" && request.method === "GET")
    return json({ enabled: true });
  if (path === "/api/sso/start" && request.method === "POST") {
    try {
    if (!(await allowLoginIpAttempt(context.rateLimits, request)))
      return json({ error: TOO_MANY_ATTEMPTS_MESSAGE }, 429);
    const input = await body(request);
    if (!input || typeof input.email !== "string" || !input.email)
      return json({ error: "不正なリクエストです" }, 400);
    const url = new URL(request.url);
    const started = await startSsoLogin(deps, {
      email: input.email,
      redirectUri: `${url.origin}/api/sso/callback`,
      stateToken: createSessionToken(),
      nonceToken: createSessionToken(),
      codeVerifier: createPkceVerifier(),
    });
    return started
      ? (() => {
          const response = json(started);
          response.headers.set("set-cookie", stateCookie(new URL(started.redirectUrl).searchParams.get("state") ?? ""));
          return response;
        })()
      : json({ error: "SSO設定が見つかりません" }, 404);
    } catch (error) {
      context.reportError?.(error);
      if (error instanceof RateLimitUnavailableError)
        return json({ error: "アクセス制限を確認できないため処理できません" }, 503);
      return json({ error: "サーバーでエラーが発生しました。時間をおいて再度お試しください" }, 500);
    }
  }
  if (path === "/api/sso/callback" && request.method === "GET") {
    const url = new URL(request.url);
    const storedState = cookieValue(request, "sso_state");
    if (storedState === null || storedState !== url.searchParams.get("state")) {
      return new Response(null, {
        status: 302,
        headers: { location: "/?ssoError=state", "set-cookie": expiredStateCookie },
      });
    }
    const result = await completeSsoLogin(deps, {
      code: url.searchParams.get("code") ?? "",
      state: url.searchParams.get("state") ?? "",
      redirectUri: `${url.origin}/api/sso/callback`,
    });
    if (result.kind === "ok") {
      let challenge;
      try {
        if (!context.auth.twoFactor)
          throw new Error("two-factor repository unavailable");
        challenge = await issueLoginChallenge(
          context.auth.twoFactor,
          result.user,
          context.now(),
          true,
        );
      } catch (error) {
        context.reportError?.(error);
        return new Response(null, {
          status: 302,
          headers: {
            location: "/?ssoError=two-factor",
            "set-cookie": expiredStateCookie,
          },
        });
      }
      if (challenge.kind !== "not-required") {
        const challengeBody =
          challenge.kind === "verify"
            ? { twoFactor: "verify", challengeToken: challenge.challengeToken }
            : {
                twoFactor: "enroll",
                challengeToken: challenge.challengeToken,
                secret: challenge.secret,
                otpauthUri: challenge.otpauthUri,
              };
        return new Response(null, {
          status: 302,
          headers: {
            location: `/#ssoTwoFactor=${encodeURIComponent(JSON.stringify(challengeBody))}`,
            "set-cookie": expiredStateCookie,
          },
        });
      }
      const response = await context.loginSession(result.user);
      const headers = new Headers(response.headers);
      headers.set("location", "/");
      headers.append("set-cookie", expiredStateCookie);
      return new Response(null, {
        status: 302,
        headers,
      });
    }
    return new Response(null, {
      status: 302,
      headers: { location: `/?ssoError=${encodeURIComponent(result.reason)}`, "set-cookie": expiredStateCookie },
    });
  }
  if (path === "/api/tenant-sso") {
    const tenantId = request.headers.get("x-tenant-id");
    if (!tenantId) return json({ error: "テナントを指定してください" }, 400);
    if (
      !context.sessionUser ||
      (context.sessionUser.roleId !== OWNER_ROLE_ID &&
        context.sessionUser.roleId !== SUPER_ADMIN_ROLE_ID)
    )
      return json({ error: "権限がありません" }, 403);
    if (
      context.sessionUser.roleId !== SUPER_ADMIN_ROLE_ID &&
      context.sessionUser.tenantId !== tenantId
    )
      return json({ error: "権限がありません" }, 403);
    if (request.method === "GET") {
      const value = await getTenantSso(deps, tenantId);
      return value ? json(value) : json({ error: "Not found" }, 404);
    }
    if (request.method === "PUT") {
      const input = await body(request);
      if (
        !input ||
        typeof input.issuer !== "string" ||
        typeof input.clientId !== "string" ||
        !Array.isArray(input.allowedDomains) ||
        input.allowedDomains.some((value) => typeof value !== "string") ||
        typeof input.required !== "boolean"
      )
        return json({ error: "不正なリクエストです" }, 400);
      try {
        const before = await getTenantSso(deps, tenantId);
        const current = await saveTenantSso(deps, {
          tenantId,
          issuer: input.issuer,
          clientId: input.clientId,
          clientSecret:
            typeof input.clientSecret === "string"
              ? input.clientSecret
              : undefined,
          allowedDomains: input.allowedDomains as string[],
          required: input.required,
        });
        if (context.depsForTenant)
          await context.depsForTenant(tenantId).actions.append(
            "sso-settings",
            tenantId,
            before ?? null,
            { ...current, clientSecretChanged: typeof input.clientSecret === "string" && Boolean(input.clientSecret.trim()) },
            { tenantId, userId: context.sessionUser.id, name: context.sessionUser.displayName },
          );
        return json(
          current,
        );
      } catch (error) {
        if (!(error instanceof SsoValidationError)) {
          context.reportError?.(error);
          return json({ error: "サーバーでエラーが発生しました。時間をおいて再度お試しください" }, 500);
        }
        return json(
          {
            error:
              error.message,
          },
          400,
        );
      }
    }
    if (request.method === "DELETE") {
      const before = await getTenantSso(deps, tenantId);
      await deleteTenantSso(deps, tenantId);
      if (before && context.depsForTenant)
        await context.depsForTenant(tenantId).actions.append(
          "sso-settings",
          tenantId,
          before,
          null,
          { tenantId, userId: context.sessionUser.id, name: context.sessionUser.displayName },
        );
      return json({});
    }
  }
  return json({ error: "Not found" }, 404);
};
