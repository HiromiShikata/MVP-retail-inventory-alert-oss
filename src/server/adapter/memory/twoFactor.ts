import type {
  LoginChallenge,
  TotpEnrollment,
  TwoFactorRepository,
} from "../../usecases/twoFactor";
import {
  TWO_FACTOR_LOCK_SECONDS,
  TWO_FACTOR_MAX_ATTEMPTS,
} from "../../usecases/twoFactor";
type Attempt = { count: number; lockedUntil: number | null };
export class MemoryTwoFactorRepository implements TwoFactorRepository {
  private readonly enrollments = new Map<string, TotpEnrollment>();
  private readonly recoveryCodes = new Map<
    string,
    Map<string, string | null>
  >();
  private readonly attempts = new Map<string, Attempt>();
  private readonly lastCounters = new Map<string, number>();
  private readonly challenges = new Map<string, LoginChallenge>();
  private readonly tenantRequirements = new Map<string, boolean>();
  async getEnrollment(userId: string) {
    return this.enrollments.get(userId);
  }
  async savePendingEnrollment(userId: string, secret: string) {
    this.lastCounters.delete(userId);
    this.enrollments.set(userId, { userId, secret, enabledAt: null });
  }
  async enableEnrollment(userId: string, enabledAt: string, hashes: string[]) {
    const current = this.enrollments.get(userId);
    if (current) this.enrollments.set(userId, { ...current, enabledAt });
    this.recoveryCodes.set(userId, new Map(hashes.map((hash) => [hash, null])));
  }
  async deleteEnrollment(userId: string) {
    this.enrollments.delete(userId);
    this.recoveryCodes.delete(userId);
    this.attempts.delete(userId);
    this.lastCounters.delete(userId);
  }
  async consumeTotpCounter(userId: string, counter: number) {
    const enrollment = this.enrollments.get(userId);
    if (!enrollment) return false;
    const previous = this.lastCounters.get(userId);
    if (previous !== undefined && counter <= previous) return false;
    this.lastCounters.set(userId, counter);
    return true;
  }
  async claimAttempt(userId: string, now: Date) {
    const current = this.attempts.get(userId) ?? {
      count: 0,
      lockedUntil: null,
    };
    if (current.lockedUntil !== null && now.getTime() < current.lockedUntil)
      return false;
    const count = current.lockedUntil !== null ? 1 : current.count + 1;
    this.attempts.set(userId, {
      count,
      lockedUntil:
        count >= TWO_FACTOR_MAX_ATTEMPTS
          ? now.getTime() + TWO_FACTOR_LOCK_SECONDS * 1000
          : null,
    });
    return true;
  }
  async resetAttempts(userId: string) {
    this.attempts.delete(userId);
  }
  async replaceRecoveryCodes(userId: string, hashes: string[]) {
    this.recoveryCodes.set(userId, new Map(hashes.map((hash) => [hash, null])));
  }
  async countUnusedRecoveryCodes(userId: string) {
    return [...(this.recoveryCodes.get(userId)?.values() ?? [])].filter(
      (value) => value === null,
    ).length;
  }
  async consumeRecoveryCode(userId: string, hash: string, usedAt: string) {
    const codes = this.recoveryCodes.get(userId);
    if (!codes || !codes.has(hash) || codes.get(hash) !== null) return false;
    codes.set(hash, usedAt);
    return true;
  }
  async createChallenge(tokenHash: string, challenge: LoginChallenge) {
    this.challenges.set(tokenHash, challenge);
  }
  async getChallenge(tokenHash: string) {
    return this.challenges.get(tokenHash);
  }
  async deleteChallenge(tokenHash: string) {
    return this.challenges.delete(tokenHash);
  }
  async isRequiredForTenant(tenantId: string) {
    return this.tenantRequirements.get(tenantId) === true;
  }
  async setRequiredForTenant(tenantId: string, required: boolean) {
    this.tenantRequirements.set(tenantId, required);
  }
}
