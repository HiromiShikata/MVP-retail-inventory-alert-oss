import { env } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { D1ActionLog } from "../adapter/d1/actionLog";

const migrations = import.meta.glob("../../../migrations/*.sql", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

const tenantA = "T-AUDIT-A";
const tenantB = "T-AUDIT-B";
const rows = [
  ["AUDIT-A-1", "user", "user-a", "2026-12-01T00:00:00.000Z", "U-A", "Alice", { displayName: "山田太郎" }],
  ["AUDIT-A-2", "role", "role-a", "2026-12-10T00:00:00.000Z", "U-B", "Bob", { name: "店長ロール" }],
  ["AUDIT-A-3", "organization", "org-a", "2026-12-20T00:00:00.000Z", "U-A", "Alice", { id: "org-a" }],
  ["AUDIT-B-1", "user", "user-b", "2026-12-15T00:00:00.000Z", "U-C", "Carol", { displayName: "別テナント" }],
] as const;

const applyMigration = async (sql: string) => {
  const statements = sql.split(";").map((value) => value.trim()).filter(Boolean);
  for (let index = 0; index < statements.length; index += 50)
    await env.DB.batch(statements.slice(index, index + 50).map((statement) => env.DB.prepare(statement)));
};

describe("D1 audit-log search", () => {
  beforeAll(async () => {
    for (const [, sql] of Object.entries(migrations).sort(([left], [right]) => left.localeCompare(right))) await applyMigration(sql);
    await env.DB.prepare("DELETE FROM action_log WHERE id LIKE 'AUDIT-%'").run();
    for (const [id, kind, target, at, actorUserId, actorName, after] of rows)
      await env.DB.prepare("INSERT INTO action_log (id,kind,target,before,after,at,tenant_id,actor_user_id,actor_name) VALUES (?,?,?,?,?,?,?,?,?)")
        .bind(id, kind, target, JSON.stringify(null), JSON.stringify(after), at, id === "AUDIT-B-1" ? tenantB : tenantA, actorUserId, actorName).run();
  });

  it.each([
    { name: "kind", filter: { kind: "user" }, ids: ["AUDIT-A-1"] },
    { name: "actorUserId", filter: { actorUserId: "U-A" }, ids: ["AUDIT-A-3", "AUDIT-A-1"] },
    { name: "target", filter: { target: "role-a" }, ids: ["AUDIT-A-2"] },
    { name: "displayed target name", filter: { target: "長ロー" }, ids: ["AUDIT-A-2"] },
    { name: "from", filter: { from: "2026-12-10T00:00:00.000Z" }, ids: ["AUDIT-A-3", "AUDIT-A-2"] },
    { name: "to", filter: { to: "2026-12-10T00:00:00.000Z" }, ids: ["AUDIT-A-2", "AUDIT-A-1"] },
  ])("applies the $name filter with inclusive timestamps", async ({ filter, ids }) => {
    const page = await new D1ActionLog(env.DB, tenantA).search({ tenantId: tenantA, limit: 50, offset: 0, ...filter });
    expect(page.items.map((item) => item.id)).toEqual(ids);
  });

  it("combines every filter and applies limit and offset after newest-first ordering", async () => {
    const page = await new D1ActionLog(env.DB, tenantA).search({
      tenantId: tenantA,
      kind: "user",
      actorUserId: "U-A",
      target: "user-a",
      from: "2026-12-01T00:00:00.000Z",
      to: "2026-12-20T00:00:00.000Z",
      limit: 1,
      offset: 0,
    });
    expect(page).toMatchObject({ total: 1, items: [{ id: "AUDIT-A-1", kind: "user", target: "user-a", actorUserId: "U-A", actorName: "Alice" }] });
  });

  it("isolates rows by tenant and preserves the filtered total for pagination", async () => {
    const page = await new D1ActionLog(env.DB, tenantA).search({ tenantId: tenantA, limit: 1, offset: 1 });
    expect(page.total).toBe(3);
    expect(page.items.map((item) => item.id)).toEqual(["AUDIT-A-2"]);
    expect(page.items.some((item) => item.id === "AUDIT-B-1")).toBe(false);
  });
});
