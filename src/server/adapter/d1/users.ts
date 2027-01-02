import type { ManagedUser, UserAdminRepository } from "../../usecases/users";
import { ConflictError } from "../../domain/errors";

type UserRow = {
  id: string;
  displayName: string;
  passwordHash: string;
  disabledAt: string | null;
  roleId: string;
  tenantId: string;
  email: string | null;
};
type AffiliationRow = { id: string; orgUnitId: string };

export class D1UserAdminRepository implements UserAdminRepository {
  constructor(private readonly db: D1Database) {}

  private async affiliations(
    userIds: readonly string[],
  ): Promise<Map<string, string[]>> {
    if (userIds.length === 0) return new Map();
    const placeholders = userIds.map(() => "?").join(",");
    const rows = (
      await this.db
        .prepare(
          `SELECT user_id id, org_unit_id orgUnitId FROM user_org_units WHERE user_id IN (${placeholders})`,
        )
        .bind(...userIds)
        .all<AffiliationRow>()
    ).results;
    const result = new Map<string, string[]>();
    for (const row of rows)
      result.set(row.id, [...(result.get(row.id) ?? []), row.orgUnitId]);
    return result;
  }

  private toUser(
    row: UserRow,
    orgUnitIds: string[],
  ): ManagedUser & { passwordHash: string } {
    return {
      id: row.id,
      displayName: row.displayName,
      tenantId: row.tenantId,
      roleId: row.roleId,
      orgUnitIds,
      disabled: row.disabledAt !== null,
      passwordHash: row.passwordHash,
      ...(row.email === null ? {} : { email: row.email }),
    };
  }

  async list(tenantId: string): Promise<ManagedUser[]> {
    const rows = (
      await this.db
        .prepare(
          "SELECT id, display_name displayName, password_hash passwordHash, disabled_at disabledAt, role_id roleId, tenant_id tenantId, email FROM users WHERE tenant_id=?",
        )
        .bind(tenantId)
        .all<UserRow>()
    ).results;
    const affiliations = await this.affiliations(rows.map((row) => row.id));
    return rows.map((row) => this.toUser(row, affiliations.get(row.id) ?? []));
  }

  async get(id: string): Promise<ManagedUser | undefined> {
    const row = await this.db
      .prepare(
        "SELECT id, display_name displayName, password_hash passwordHash, disabled_at disabledAt, role_id roleId, tenant_id tenantId, email FROM users WHERE id=?",
      )
      .bind(id)
      .first<UserRow>();
    if (!row) return undefined;
    const affiliations = await this.affiliations([id]);
    return this.toUser(row, affiliations.get(id) ?? []);
  }

  async save(user: ManagedUser): Promise<void> {
    const current = await this.get(user.id);
    if (current && current.tenantId !== user.tenantId)
      throw new Error("別のテナントの利用者は変更できません");
    const passwordHash = user.passwordHash ?? current?.passwordHash;
    if (passwordHash === undefined)
      throw new Error("passwordHash is required for a new user");
    const userStatement =
      current === undefined
        ? this.db
            .prepare(
              "INSERT INTO users (id, display_name, password_hash, disabled_at, role_id, tenant_id, email) VALUES (?, ?, ?, ?, ?, ?, ?)",
            )
            .bind(
              user.id,
              user.displayName,
              passwordHash,
              user.disabled ? new Date().toISOString() : null,
              user.roleId,
              user.tenantId,
              user.email ?? null,
            )
        : this.db
            .prepare(
              "UPDATE users SET display_name=?, password_hash=?, disabled_at=?, role_id=?, email=? WHERE id=? AND tenant_id=?",
            )
            .bind(
              user.displayName,
              passwordHash,
              user.disabled ? new Date().toISOString() : null,
              user.roleId,
              user.email ?? null,
              user.id,
              user.tenantId,
            );
    const statements = [
      userStatement,
      this.db
        .prepare("DELETE FROM user_org_units WHERE user_id=?")
        .bind(user.id),
      ...user.orgUnitIds.map((orgUnitId) =>
        this.db
          .prepare(
            "INSERT INTO user_org_units (user_id, org_unit_id) VALUES (?, ?)",
          )
          .bind(user.id, orgUnitId),
      ),
    ];
    try {
      await this.db.batch(statements);
    } catch (error) {
      if (current === undefined) throw new ConflictError("既に存在します");
      throw error;
    }
  }

  async findByTenantAndEmail(
    tenantId: string,
    email: string,
  ): Promise<ManagedUser[]> {
    return (await this.list(tenantId)).filter(
      (user) => user.email?.trim().toLowerCase() === email.trim().toLowerCase(),
    );
  }

  async delete(id: string): Promise<void> {
    await this.db.batch([
      this.db.prepare("DELETE FROM sessions WHERE user_id=?").bind(id),
      this.db.prepare("DELETE FROM user_org_units WHERE user_id=?").bind(id),
      this.db.prepare("DELETE FROM user_totp WHERE user_id=?").bind(id),
      this.db
        .prepare("DELETE FROM user_recovery_codes WHERE user_id=?")
        .bind(id),
      this.db.prepare("DELETE FROM users WHERE id=?").bind(id),
    ]);
  }
}
