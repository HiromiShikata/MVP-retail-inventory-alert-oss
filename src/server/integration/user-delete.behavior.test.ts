import { env } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import migration1 from "../../../migrations/0001_init.sql?raw";
import migration2 from "../../../migrations/0002_seed.sql?raw";
import migration3 from "../../../migrations/0003_thresholds.sql?raw";
import migration4 from "../../../migrations/0004_voucher_store.sql?raw";
import migration5 from "../../../migrations/0005_market_price.sql?raw";
import migration6 from "../../../migrations/0006_return_deadline.sql?raw";
import migration7 from "../../../migrations/0007_auth.sql?raw";
import migration8 from "../../../migrations/0008_tenancy_roles_org.sql?raw";
import migration25 from "../../../migrations/0025_two_factor.sql?raw";
import migration26 from "../../../migrations/0026_audit_log_actor.sql?raw";
import { D1UserAdminRepository } from "../adapter/d1/users";

const database = env.DB;
const applyMigration = async (sql: string) => {
  const statements = sql
    .split(";")
    .map((value) => value.trim())
    .filter(Boolean);
  for (let index = 0; index < statements.length; index += 50)
    await database.batch(
      statements
        .slice(index, index + 50)
        .map((statement) => database.prepare(statement)),
    );
};

describe("D1 user deletion behavior", () => {
  beforeAll(async () => {
    await applyMigration(migration1);
    if (
      !(
        await database
          .prepare("SELECT COUNT(*) count FROM products")
          .first<{ count: number }>()
      )?.count
    )
      await applyMigration(migration2);
    await applyMigration(migration3);
    await applyMigration(migration4);
    await applyMigration(migration5);
    await applyMigration(migration6);
    await applyMigration(migration7);
    await applyMigration(migration8);
    await applyMigration(migration25);
    await applyMigration(migration26);
  });

  it("deletes the user, affiliations, and sessions", async () => {
    const userId = "U-DELETE-BEHAVIOR";
    await database
      .prepare(
        "INSERT OR REPLACE INTO users (id, display_name, password_hash, created_at, tenant_id) VALUES (?, ?, ?, ?, ?)",
      )
      .bind(
        userId,
        "Delete behavior",
        "hash",
        "2026-12-20T00:00:00Z",
        "T-SAMPLE",
      )
      .run();
    await database
      .prepare(
        "INSERT OR REPLACE INTO user_org_units (user_id, org_unit_id) VALUES (?, ?)",
      )
      .bind(userId, "OU-T-SAMPLE")
      .run();
    await database
      .prepare(
        "INSERT OR REPLACE INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)",
      )
      .bind("token-delete-behavior", userId, "2026-12-21T00:00:00Z")
      .run();
    await database
      .prepare(
        "INSERT OR REPLACE INTO user_totp (user_id, secret, enabled_at) VALUES (?, ?, ?)",
      )
      .bind(userId, "totp-delete-behavior", "2026-12-20T00:00:00Z")
      .run();
    await database
      .prepare(
        "INSERT OR REPLACE INTO user_recovery_codes (user_id, code_hash) VALUES (?, ?)",
      )
      .bind(userId, "recovery-delete-behavior")
      .run();
    await new D1UserAdminRepository(database).delete(userId);
    expect(
      await database
        .prepare("SELECT COUNT(*) count FROM users WHERE id=?")
        .bind(userId)
        .first<{ count: number }>(),
    ).toEqual({ count: 0 });
    expect(
      await database
        .prepare("SELECT COUNT(*) count FROM user_org_units WHERE user_id=?")
        .bind(userId)
        .first<{ count: number }>(),
    ).toEqual({ count: 0 });
    expect(
      await database
        .prepare("SELECT COUNT(*) count FROM sessions WHERE user_id=?")
        .bind(userId)
        .first<{ count: number }>(),
    ).toEqual({ count: 0 });
    expect(
      await database
        .prepare("SELECT COUNT(*) count FROM user_totp WHERE user_id=?")
        .bind(userId)
        .first<{ count: number }>(),
    ).toEqual({ count: 0 });
    expect(
      await database
        .prepare(
          "SELECT COUNT(*) count FROM user_recovery_codes WHERE user_id=?",
        )
        .bind(userId)
        .first<{ count: number }>(),
    ).toEqual({ count: 0 });
  });

  it("keeps the user when a deletion statement fails", async () => {
    const userId = "U-DELETE-ATOMICITY";
    await database
      .prepare(
        "INSERT OR REPLACE INTO users (id, display_name, password_hash, created_at, tenant_id) VALUES (?, ?, ?, ?, ?)",
      )
      .bind(
        userId,
        "Delete atomicity",
        "hash",
        "2026-12-20T00:00:00Z",
        "T-SAMPLE",
      )
      .run();
    await database.prepare("DROP TABLE user_recovery_codes").run();

    await expect(new D1UserAdminRepository(database).delete(userId)).rejects.toThrow(
      /no such table/i,
    );
    expect(
      await database
        .prepare("SELECT COUNT(*) count FROM users WHERE id=?")
        .bind(userId)
        .first<{ count: number }>(),
    ).toEqual({ count: 1 });
  });
});
