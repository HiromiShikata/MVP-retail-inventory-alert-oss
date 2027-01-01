import type { AccessContext } from "../../usecases/accessContext";
import type { AuthDeps, User } from "../../usecases/ports";
import { resolveAccessContext } from "../../usecases/accessContext";
import { verifyLoginCredentials } from "../../usecases/auth";
import {
  hashRecoveryCode,
  hashTwoFactorValue,
  issueLoginChallenge,
  verifyLoginChallenge,
  type TwoFactorRepository,
} from "../../usecases/twoFactor";
import { SESSION_LIFETIME_SECONDS } from "../../domain/session";
import {
  createRecoveryCodes,
  createTotpSecret,
  buildTotpOtpauthUri,
  verifyTotpCode,
} from "../../domain/totp";
import { verifyPassword } from "../../domain/passwordHash";
import type { SsoRepository } from "../../usecases/sso";
import {
  allowLoginAttempt,
  allowTwoFactorPassword,
  TOO_MANY_ATTEMPTS_MESSAGE,
  type AuthRateLimits,
  type RateLimitBinding,
} from "./rateLimit";

export class MissingTwoFactorDependencyError extends Error {}
export const SSO_REQUIRED_ERROR = "このテナントはSSOでログインしてください";
export const isSsoRequiredForUser = async (
  sso: SsoRepository | undefined,
  user: User,
  saasEnabled = false,
): Promise<boolean> =>
  Boolean(
    saasEnabled &&
      sso &&
      user.roleId !== "super-admin" &&
      user.tenantId &&
      (await sso.getConfig(user.tenantId))?.required === true,
  );
const json = (value: unknown, status = 200, headers: HeadersInit = {}) =>
  new Response(JSON.stringify(value), {
    status,
    headers: { "content-type": "application/json;charset=utf-8", ...headers },
  });
const readJson = async (
  request: Request,
): Promise<Record<string, unknown> | null> => {
  try {
    const value: unknown = await request.json();
    return value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
};
const hashValue = (value: string) => hashTwoFactorValue(value);
const codeHash = (code: string) => hashRecoveryCode(code);
const requiredRepository = (auth: AuthDeps): TwoFactorRepository => {
  if (!auth.twoFactor) throw new MissingTwoFactorDependencyError();
  return auth.twoFactor;
};
export type TwoFactorHttpContext = {
  auth: AuthDeps;
  now: () => Date;
  saasEnabled?: boolean;
  sso?: SsoRepository;
  sessionUser: User | null;
  loginSession: (user: User) => Promise<Response>;
  loginSessionToken: (user: User) => Promise<string>;
  sessionCookie: (token: string, maxAge: number) => string;
  rateLimit?: RateLimitBinding;
  rateLimitDisabledForLocalDevelopment?: boolean;
  rateLimits?: AuthRateLimits;
};

export const handleTwoFactorLogin = async (
  request: Request,
  context: TwoFactorHttpContext,
): Promise<Response | null> => {
  if (
    new URL(request.url).pathname !== "/api/auth/login" ||
    request.method !== "POST" ||
    context.saasEnabled !== true
  )
    return null;
  const input = await readJson(request);
  if (
    !input ||
    typeof input.userId !== "string" ||
    typeof input.password !== "string" ||
    !input.userId ||
    !input.password
  )
    return json({ error: "IDとパスワードを入力してください" }, 400);
  const user = await verifyLoginCredentials(context.auth, {
    userId: input.userId,
    password: input.password,
  });
  if (!user)
    return json({ error: "IDまたはパスワードが正しくありません" }, 401);
  if (await isSsoRequiredForUser(context.sso, user, context.saasEnabled))
    return json({ error: SSO_REQUIRED_ERROR }, 403);
  const result = await issueLoginChallenge(
    requiredRepository(context.auth),
    user,
    context.now(),
  );
  if (result.kind === "not-required") return null;
  return result.kind === "verify"
    ? json({ twoFactor: "verify", challengeToken: result.challengeToken })
    : json({
        twoFactor: "enroll",
        challengeToken: result.challengeToken,
        secret: result.secret,
        otpauthUri: result.otpauthUri,
      });
};

export const handleTwoFactorChallenge = async (
  request: Request,
  context: TwoFactorHttpContext,
): Promise<Response | null> => {
  const path = new URL(request.url).pathname;
  if (
    context.saasEnabled !== true ||
    request.method !== "POST" ||
    (path !== "/api/auth/login/verify" && path !== "/api/auth/login/enroll")
  )
    return null;
  const twoFactor = requiredRepository(context.auth);
  const input = await readJson(request);
  if (
    !input ||
    typeof input.challengeToken !== "string" ||
    typeof input.code !== "string" ||
    !input.challengeToken ||
    !input.code
  )
    return json({ error: "不正なリクエストです" }, 400);
  const challengeHash = await hashValue(input.challengeToken);
  const challenge = await twoFactor.getChallenge(challengeHash);
  if (!(await allowLoginAttempt(context.rateLimits, request, challenge?.userId ?? "")))
    return json({ error: TOO_MANY_ATTEMPTS_MESSAGE }, 429);
  const user = challenge
    ? await context.auth.users.get(challenge.userId)
    : undefined;
  if (
    !challenge ||
    !user ||
    user.disabled ||
    new Date(challenge.expiresAt).getTime() <= context.now().getTime()
  )
    return json({ error: "ログインをやり直してください" }, 410);
  if (
    !challenge.ssoIssued &&
    (await isSsoRequiredForUser(context.sso, user, context.saasEnabled))
  )
    return json({ error: SSO_REQUIRED_ERROR }, 403);
  const pending = path.endsWith("/enroll");
  const result = await verifyLoginChallenge(
    twoFactor,
    challenge!,
    input.challengeToken,
    user.id,
    input.code,
    context.now(),
    pending,
  );
  if (result.kind === "locked")
    return json(
      { error: "試行回数の上限を超えました。15分後にやり直してください" },
      429,
    );
  if (result.kind === "invalid")
    return json({ error: "ログインをやり直してください" }, 410);
  if (result.kind === "wrong-code")
    return json({ error: "認証コードが正しくありません" }, 400);
  if (result.recoveryCodes)
    await context.auth.actions?.append("two-factor-enable", user.id, null, { enabled: true }, { tenantId: user.tenantId ?? null, userId: user.id, name: user.displayName });
  if (result.recoveryCodes)
    return json(
      {
        userId: user.id,
        displayName: user.displayName,
        recoveryCodes: result.recoveryCodes,
      },
      200,
      {
        "set-cookie": context.sessionCookie(
          await context.loginSessionToken(user),
          SESSION_LIFETIME_SECONDS,
        ),
      },
    );
  return context.loginSession(user);
};

export const handleTwoFactorAccountApi = async (
  request: Request,
  context: TwoFactorHttpContext,
): Promise<Response | null> => {
  if (context.saasEnabled !== true || !context.sessionUser) return null;
  const twoFactor = requiredRepository(context.auth);
  const user = context.sessionUser;
  const path = new URL(request.url).pathname;
  if (path === "/api/two-factor" && request.method === "GET") {
    const enrollment = await twoFactor.getEnrollment(user.id);
    return json({
      enabled:
        enrollment?.enabledAt !== null && enrollment?.enabledAt !== undefined,
      recoveryCodesRemaining: await twoFactor.countUnusedRecoveryCodes(user.id),
      tenantRequired: user.tenantId
        ? await twoFactor.isRequiredForTenant(user.tenantId)
        : false,
    });
  }
  if (path === "/api/two-factor/setup" && request.method === "POST") {
    const input = await readJson(request);
    if (!input || typeof input.password !== "string")
      return json({ error: "不正なリクエストです" }, 400);
    if (!(await allowTwoFactorPassword(context.rateLimit, user.id, context.rateLimitDisabledForLocalDevelopment === true)))
      return json({ error: TOO_MANY_ATTEMPTS_MESSAGE }, 429);
    if (!(await verifyPassword(input.password, user.passwordHash)))
      return json({ error: "パスワードが正しくありません" }, 400);
    if ((await twoFactor.getEnrollment(user.id))?.enabledAt)
      return json({ error: "既に登録されています" }, 409);
    const secret = createTotpSecret();
    await twoFactor.savePendingEnrollment(user.id, secret);
    return json({
      secret,
      otpauthUri: buildTotpOtpauthUri({
        issuer: "在庫アラート",
        accountName: user.id,
        secretBase32: secret,
      }),
    });
  }
  if (path === "/api/two-factor/enable" && request.method === "POST") {
    const input = await readJson(request);
    if (!input || typeof input.code !== "string")
      return json({ error: "不正なリクエストです" }, 400);
    const enrollment = await twoFactor.getEnrollment(user.id);
    if (!enrollment || enrollment.enabledAt)
      return json({ error: "登録できません" }, 409);
    const matched = await verifyTotpCode({
      secretBase32: enrollment.secret,
      code: input.code,
      epochMilliseconds: context.now().getTime(),
      afterCounter: null,
    });
    if (matched === null)
      return json({ error: "認証コードが正しくありません" }, 400);
    if (!(await twoFactor.consumeTotpCounter(user.id, matched)))
      return json({ error: "認証コードが正しくありません" }, 400);
    const recoveryCodes = createRecoveryCodes();
    await twoFactor.enableEnrollment(
      user.id,
      context.now().toISOString(),
      await Promise.all(recoveryCodes.map(codeHash)),
    );
    await context.auth.actions?.append("two-factor-enable", user.id, null, { enabled: true }, { tenantId: user.tenantId ?? null, userId: user.id, name: user.displayName });
    return json({ recoveryCodes });
  }
  if (path === "/api/two-factor" && request.method === "DELETE") {
    const input = await readJson(request);
    if (!input || typeof input.password !== "string")
      return json({ error: "不正なリクエストです" }, 400);
    if (!(await allowTwoFactorPassword(context.rateLimit, user.id, context.rateLimitDisabledForLocalDevelopment === true)))
      return json({ error: TOO_MANY_ATTEMPTS_MESSAGE }, 429);
    if (!(await verifyPassword(input.password, user.passwordHash)))
      return json({ error: "パスワードが正しくありません" }, 400);
    if (user.tenantId && (await twoFactor.isRequiredForTenant(user.tenantId)))
      return json({ error: "組織で必須のため解除できません" }, 403);
    await twoFactor.deleteEnrollment(user.id);
    await context.auth.actions?.append("two-factor-disable", user.id, { enabled: true }, { enabled: false }, { tenantId: user.tenantId ?? null, userId: user.id, name: user.displayName });
    return json({ enabled: false });
  }
  if (path === "/api/two-factor/recovery-codes" && request.method === "POST") {
    const input = await readJson(request);
    if (!input || typeof input.password !== "string")
      return json({ error: "不正なリクエストです" }, 400);
    if (!(await allowTwoFactorPassword(context.rateLimit, user.id, context.rateLimitDisabledForLocalDevelopment === true)))
      return json({ error: TOO_MANY_ATTEMPTS_MESSAGE }, 429);
    if (!(await verifyPassword(input.password, user.passwordHash)))
      return json({ error: "パスワードが正しくありません" }, 400);
    if (!(await twoFactor.getEnrollment(user.id))?.enabledAt)
      return json({ error: "登録されていません" }, 409);
    const recoveryCodes = createRecoveryCodes();
    await twoFactor.replaceRecoveryCodes(
      user.id,
      await Promise.all(recoveryCodes.map(codeHash)),
    );
    await context.auth.actions?.append("two-factor-recovery-codes-regenerate", user.id, null, { regenerated: true }, { tenantId: user.tenantId ?? null, userId: user.id, name: user.displayName });
    return json({ recoveryCodes });
  }
  return null;
};

export const handleTwoFactorTenantApi = async (
  request: Request,
  context: TwoFactorHttpContext,
): Promise<Response | null> => {
  if (
    context.saasEnabled !== true ||
    !context.sessionUser ||
    new URL(request.url).pathname !== "/api/tenant-settings/two-factor"
  )
    return null;
  const twoFactor = requiredRepository(context.auth);
  const access: AccessContext = await resolveAccessContext(
    context.auth,
    context.sessionUser,
    request.headers.get("x-tenant-id"),
  );
  if (access.user.roleId !== "owner" && access.user.roleId !== "super-admin")
    return json({ error: "権限がありません" }, 403);
  if (!access.tenantId)
    return json({ error: "テナントを選択してください" }, 400);
  if (request.method === "GET")
    return json({
      required: await twoFactor.isRequiredForTenant(access.tenantId),
    });
  if (request.method === "PUT") {
    const input = await readJson(request);
    if (!input || typeof input.required !== "boolean")
      return json({ error: "不正なリクエストです" }, 400);
    await twoFactor.setRequiredForTenant(access.tenantId, input.required);
    await context.auth.actions?.append("two-factor-requirement-update", access.tenantId, null, { required: input.required }, { tenantId: access.tenantId, userId: access.user.id, name: access.user.displayName });
    return json({ required: input.required });
  }
  return null;
};
