import type {
  LoginChallenge,
  TotpEnrollment,
  TwoFactorRepository,
} from "../../usecases/twoFactor";
import {
  TWO_FACTOR_LOCK_SECONDS,
  TWO_FACTOR_MAX_ATTEMPTS,
} from "../../usecases/twoFactor";
const rowEnrollment = (row: {
  userId: string;
  secret: string;
  enabledAt: string | null;
}): TotpEnrollment => row;
export class D1TwoFactorRepository implements TwoFactorRepository {
  constructor(private readonly db: D1Database) {}
  async getEnrollment(userId: string) {
    const row = await this.db
      .prepare(
        "SELECT user_id userId,secret,enabled_at enabledAt FROM user_totp WHERE user_id=?",
      )
      .bind(userId)
      .first<{ userId: string; secret: string; enabledAt: string | null }>();
    return row ? rowEnrollment(row) : undefined;
  }
  async savePendingEnrollment(userId: string, secret: string) {
    await this.db
      .prepare(
        "INSERT INTO user_totp(user_id,secret,enabled_at,last_counter,failed_attempts,locked_until) VALUES(?,?,NULL,NULL,0,NULL) ON CONFLICT(user_id) DO UPDATE SET secret=excluded.secret,enabled_at=NULL,last_counter=NULL,failed_attempts=0,locked_until=NULL",
      )
      .bind(userId, secret)
      .run();
  }
  async enableEnrollment(userId: string, enabledAt: string, hashes: string[]) {
    await this.db.batch([
      this.db
        .prepare(
          "UPDATE user_totp SET enabled_at=?,failed_attempts=0,locked_until=NULL WHERE user_id=?",
        )
        .bind(enabledAt, userId),
      this.db
        .prepare("DELETE FROM user_recovery_codes WHERE user_id=?")
        .bind(userId),
      ...hashes.map((hash) =>
        this.db
          .prepare(
            "INSERT INTO user_recovery_codes(user_id,code_hash) VALUES(?,?)",
          )
          .bind(userId, hash),
      ),
    ]);
  }
  async deleteEnrollment(userId: string) {
    await this.db.batch([
      this.db.prepare("DELETE FROM user_totp WHERE user_id=?").bind(userId),
      this.db
        .prepare("DELETE FROM user_recovery_codes WHERE user_id=?")
        .bind(userId),
    ]);
  }
  async consumeTotpCounter(userId: string, counter: number) {
    const result = (await this.db
      .prepare(
        "UPDATE user_totp SET last_counter=? WHERE user_id=? AND (last_counter IS NULL OR last_counter<?)",
      )
      .bind(counter, userId, counter)
      .run()) as { meta: { changes: number } };
    return result.meta.changes > 0;
  }
  async claimAttempt(userId: string, now: Date) {
    const nowIso = now.toISOString();
    const lockedUntil = new Date(
      now.getTime() + TWO_FACTOR_LOCK_SECONDS * 1000,
    ).toISOString();
    const result = (await this.db
      .prepare(
        "UPDATE user_totp SET failed_attempts=CASE WHEN locked_until IS NOT NULL AND locked_until<=? THEN 1 ELSE failed_attempts+1 END, locked_until=CASE WHEN (locked_until IS NULL AND failed_attempts+1>=?) THEN ? ELSE NULL END WHERE user_id=? AND (locked_until IS NULL OR locked_until<=?)",
      )
      .bind(nowIso, TWO_FACTOR_MAX_ATTEMPTS, lockedUntil, userId, nowIso)
      .run()) as { meta: { changes: number } };
    return result.meta.changes > 0;
  }
  async resetAttempts(userId: string) {
    await this.db
      .prepare(
        "UPDATE user_totp SET failed_attempts=0,locked_until=NULL WHERE user_id=?",
      )
      .bind(userId)
      .run();
  }
  async replaceRecoveryCodes(userId: string, hashes: string[]) {
    await this.db.batch([
      this.db
        .prepare("DELETE FROM user_recovery_codes WHERE user_id=?")
        .bind(userId),
      ...hashes.map((hash) =>
        this.db
          .prepare(
            "INSERT INTO user_recovery_codes(user_id,code_hash) VALUES(?,?)",
          )
          .bind(userId, hash),
      ),
    ]);
  }
  async countUnusedRecoveryCodes(userId: string) {
    const row = await this.db
      .prepare(
        "SELECT COUNT(*) count FROM user_recovery_codes WHERE user_id=? AND used_at IS NULL",
      )
      .bind(userId)
      .first<{ count: number }>();
    return row?.count ?? 0;
  }
  async consumeRecoveryCode(userId: string, codeHash: string, usedAt: string) {
    const result = (await this.db
      .prepare(
        "UPDATE user_recovery_codes SET used_at=? WHERE user_id=? AND code_hash=? AND used_at IS NULL",
      )
      .bind(usedAt, userId, codeHash)
      .run()) as { meta: { changes: number } };
    return result.meta.changes > 0;
  }
  async createChallenge(tokenHash: string, challenge: LoginChallenge) {
    await this.db
      .prepare(
        "INSERT INTO login_challenges(token_hash,user_id,expires_at,sso_issued) VALUES(?,?,?,?)",
      )
      .bind(tokenHash, challenge.userId, challenge.expiresAt, challenge.ssoIssued ? 1 : 0)
      .run();
  }
  async getChallenge(tokenHash: string) {
    const row = await this.db
      .prepare(
        "SELECT user_id userId,expires_at expiresAt,sso_issued ssoIssued FROM login_challenges WHERE token_hash=?",
      )
      .bind(tokenHash)
      .first<Omit<LoginChallenge, "ssoIssued"> & { ssoIssued: number }>();
    return row
      ? { ...row, ssoIssued: row.ssoIssued === 1 }
      : undefined;
  }
  async deleteChallenge(tokenHash: string) {
    const result = (await this.db
      .prepare("DELETE FROM login_challenges WHERE token_hash=?")
      .bind(tokenHash)
      .run()) as { meta: { changes: number } };
    return result.meta.changes > 0;
  }
  async isRequiredForTenant(tenantId: string) {
    const row = await this.db
      .prepare("SELECT two_factor_required required FROM tenants WHERE id=?")
      .bind(tenantId)
      .first<{ required: number }>();
    return row?.required === 1;
  }
  async setRequiredForTenant(tenantId: string, required: boolean) {
    await this.db
      .prepare("UPDATE tenants SET two_factor_required=? WHERE id=?")
      .bind(required ? 1 : 0, tenantId)
      .run();
  }
}
