import { createSessionToken, hashSessionToken, SESSION_LIFETIME_SECONDS } from "../domain/session";
import { hashPassword, passwordHashNeedsUpgrade, verifyPassword } from "../domain/passwordHash";
import type { AuthDeps, User } from "./ports";

// Same Argon2id parameters as the hashes hashPassword creates, so an unknown user costs the same as a known one.
const DUMMY_PASSWORD_HASH = "argon2id$v=19$m=19456,t=2,p=1$ZHVtbXktc2FsdC0wMDAwMQ==$ieH65n63cTqaMd2KyV8Q57N8KLlnUB6+t+4nRDalPJk=";

export const verifyLoginCredentials = async (deps: AuthDeps, input: { userId: string; password: string }, knownUser?: User | null): Promise<User | null> => {
  const user = knownUser === undefined ? await deps.users.get(input.userId) : knownUser;
  const passwordMatches = await verifyPassword(input.password, user && !user.disabled ? user.passwordHash : DUMMY_PASSWORD_HASH);
  if (!user || user.disabled || !passwordMatches) return null;
  if (passwordHashNeedsUpgrade(user.passwordHash)) await deps.users.upsert({ ...user, passwordHash: await hashPassword(input.password) });
  return user;
};

export const loginUser = async (deps: AuthDeps, input: { userId: string; password: string }, now: Date, knownUser?: User | null, saasEnabled = true): Promise<{ sessionToken: string; expiresAt: string } | null> => {
  const user = await verifyLoginCredentials(deps, input, knownUser);
  if (!user) return null;
  const sessionToken = createSessionToken();
  const expiresAt = new Date(now.getTime() + SESSION_LIFETIME_SECONDS * 1000).toISOString();
  await deps.sessions.create(await hashSessionToken(sessionToken), { userId: user.id, expiresAt });
  if (saasEnabled) await deps.actions?.append("login", user.id, null, null, { tenantId: user.tenantId ?? null, userId: user.id, name: user.displayName });
  return { sessionToken, expiresAt };
};

export const findSessionUserDetails = async (deps: AuthDeps, sessionToken: string, now: Date): Promise<User | null> => {
  const tokenHash = await hashSessionToken(sessionToken);
  const joined = await deps.sessions.getUser?.(tokenHash);
  const record = joined?.record ?? await deps.sessions.get(tokenHash);
  if (!record || new Date(record.expiresAt).getTime() <= now.getTime()) return null;
  const user = joined?.user ?? await deps.users.get(record.userId);
  return user && !user.disabled ? user : null;
};

export const findSessionUser = async (deps: AuthDeps, sessionToken: string, now: Date): Promise<{ userId: string } | null> => {
  const user = await findSessionUserDetails(deps, sessionToken, now);
  return user ? { userId: user.id } : null;
};

export const logoutSession = async (deps: AuthDeps, sessionToken: string): Promise<void> => deps.sessions.delete(await hashSessionToken(sessionToken));
