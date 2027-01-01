export const LOGIN_CHALLENGE_LIFETIME_SECONDS = 300;
export const TWO_FACTOR_MAX_ATTEMPTS = 10;
export const TWO_FACTOR_LOCK_SECONDS = 900;
export type TotpEnrollment = {
  userId: string;
  secret: string;
  enabledAt: string | null;
};
export type LoginChallenge = {
  userId: string;
  expiresAt: string;
  ssoIssued?: boolean;
};
export interface TwoFactorRepository {
  getEnrollment(userId: string): Promise<TotpEnrollment | undefined>;
  savePendingEnrollment(userId: string, secret: string): Promise<void>;
  enableEnrollment(
    userId: string,
    enabledAt: string,
    recoveryCodeHashes: string[],
  ): Promise<void>;
  deleteEnrollment(userId: string): Promise<void>;
  consumeTotpCounter(userId: string, counter: number): Promise<boolean>;
  claimAttempt(userId: string, now: Date): Promise<boolean>;
  resetAttempts(userId: string): Promise<void>;
  replaceRecoveryCodes(
    userId: string,
    recoveryCodeHashes: string[],
  ): Promise<void>;
  countUnusedRecoveryCodes(userId: string): Promise<number>;
  consumeRecoveryCode(
    userId: string,
    codeHash: string,
    usedAt: string,
  ): Promise<boolean>;
  createChallenge(tokenHash: string, challenge: LoginChallenge): Promise<void>;
  getChallenge(tokenHash: string): Promise<LoginChallenge | undefined>;
  deleteChallenge(tokenHash: string): Promise<boolean>;
  isRequiredForTenant(tenantId: string): Promise<boolean>;
  setRequiredForTenant(tenantId: string, required: boolean): Promise<void>;
}
import {
  buildTotpOtpauthUri,
  createRecoveryCodes,
  createTotpSecret,
  normalizeRecoveryCode,
  verifyTotpCode,
} from "../domain/totp";
import { hashSessionToken, createSessionToken } from "../domain/session";

export type LoginChallengeIssue =
  | { kind: "not-required" }
  | { kind: "verify"; challengeToken: string }
  | {
      kind: "enroll";
      challengeToken: string;
      secret: string;
      otpauthUri: string;
    };

export const hashTwoFactorValue = (value: string): Promise<string> =>
  hashSessionToken(value);
export const hashRecoveryCode = (code: string): Promise<string> =>
  hashTwoFactorValue(normalizeRecoveryCode(code));

export const issueLoginChallenge = async (
  repository: TwoFactorRepository,
  user: TotpUser,
  now: Date,
  ssoIssued = false,
): Promise<LoginChallengeIssue> => {
  const enrollment = await repository.getEnrollment(user.id);
  const required =
    user.tenantId !== null && user.tenantId !== undefined
      ? await repository.isRequiredForTenant(user.tenantId)
      : false;
  if (!enrollment?.enabledAt && !required) return { kind: "not-required" };
  const challengeToken = createSessionToken();
  await repository.createChallenge(await hashTwoFactorValue(challengeToken), {
    userId: user.id,
    expiresAt: new Date(
      now.getTime() + LOGIN_CHALLENGE_LIFETIME_SECONDS * 1000,
    ).toISOString(),
    ssoIssued,
  });
  if (enrollment?.enabledAt) return { kind: "verify", challengeToken };
  const secret = createTotpSecret();
  await repository.savePendingEnrollment(user.id, secret);
  return {
    kind: "enroll",
    challengeToken,
    secret,
    otpauthUri: buildTotpOtpauthUri({
      issuer: "在庫アラート",
      accountName: user.id,
      secretBase32: secret,
    }),
  };
};

export type TotpUser = { id: string; tenantId?: string | null };
export type ChallengeVerification =
  | { kind: "invalid" }
  | { kind: "locked" }
  | { kind: "wrong-code" }
  | { kind: "verified"; userId: string; recoveryCodes: string[] | null };

export const verifyLoginChallenge = async (
  repository: TwoFactorRepository,
  challenge: LoginChallenge,
  challengeToken: string,
  userId: string,
  code: string,
  now: Date,
  enroll: boolean,
): Promise<ChallengeVerification> => {
  if (new Date(challenge.expiresAt).getTime() <= now.getTime())
    return { kind: "invalid" };
  if (!(await repository.claimAttempt(userId, now))) return { kind: "locked" };
  const enrollment = await repository.getEnrollment(userId);
  if (
    !enrollment ||
    (enroll ? enrollment.enabledAt !== null : enrollment.enabledAt === null)
  )
    return { kind: "invalid" };
  const matchedCounter = await verifyTotpCode({
    secretBase32: enrollment.secret,
    code,
    epochMilliseconds: now.getTime(),
    afterCounter: null,
  });
  let valid = matchedCounter !== null;
  if (!enroll && matchedCounter !== null)
    valid = await repository.consumeTotpCounter(userId, matchedCounter);
  if (!enroll && !valid)
    valid = await repository.consumeRecoveryCode(
      userId,
      await hashRecoveryCode(code),
      now.toISOString(),
    );
  if (!valid) return { kind: "wrong-code" };
  if (
    !(await repository.deleteChallenge(
      await hashTwoFactorValue(challengeToken),
    ))
  )
    return { kind: "invalid" };
  await repository.resetAttempts(userId);
  if (enroll) {
    if (matchedCounter === null) return { kind: "wrong-code" };
    const recoveryCodes = createRecoveryCodes();
    await repository.enableEnrollment(
      userId,
      now.toISOString(),
      await Promise.all(recoveryCodes.map(hashRecoveryCode)),
    );
    if (!(await repository.consumeTotpCounter(userId, matchedCounter)))
      return { kind: "wrong-code" };
    return { kind: "verified", userId, recoveryCodes };
  }
  return { kind: "verified", userId, recoveryCodes: null };
};
