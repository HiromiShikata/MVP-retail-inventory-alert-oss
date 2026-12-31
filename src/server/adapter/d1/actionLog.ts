import type { ActionLogRepository } from "../../usecases/ports";
import type { AsOfActionLog } from "../../domain/asOf";
import type { AuditLogActor, AuditLogEntry, AuditLogFilter, AuditLogPage } from "../../domain/auditLog";

type ActionLogRow = {
  id: string;
  kind: string;
  target: string;
  at: string;
  before: string | null;
  after: string | null;
  actorUserId: string | null;
  actorName: string | null;
};

const parseStored = (value: string | null): unknown =>
  value === null ? null : JSON.parse(value);

export class D1ActionLog implements ActionLogRepository {
  constructor(
    private readonly db: D1Database,
    private readonly tenantId: string | null,
  ) {}

  async append(
    kind: string,
    target: string,
    before: unknown,
    after: unknown,
    actor?: AuditLogActor,
  ): Promise<void> {
    await this.db
      .prepare(
        "INSERT INTO action_log (id,kind,target,before,after,at,tenant_id,actor_user_id,actor_name) VALUES(?,?,?,?,?,?,?,?,?)",
      )
      .bind(
        crypto.randomUUID(),
        kind,
        target,
        JSON.stringify(before),
        JSON.stringify(after),
        new Date().toISOString(),
        actor ? actor.tenantId : this.tenantId,
        actor?.userId ?? null,
        actor?.name ?? null,
      )
      .run();
  }

  async list(limit: number): Promise<unknown[]> {
    return (
      await this.db
        .prepare("SELECT * FROM action_log WHERE tenant_id=? ORDER BY at DESC LIMIT ?")
        .bind(this.tenantId, limit)
        .all()
    ).results;
  }

  async listByTarget(kind: string, target: string): Promise<AsOfActionLog[]> {
    const rows = (
      await this.db
        .prepare(
          "SELECT kind,target,at,before,after FROM action_log WHERE tenant_id=? AND kind=? AND target=? ORDER BY at",
        )
        .bind(this.tenantId, kind, target)
        .all<{ kind: string; target: string; at: string; before: string | null; after: string | null }>()
    ).results;
    return rows.map((row): AsOfActionLog => ({
      kind: row.kind,
      target: row.target,
      at: row.at,
      before: row.before ? (JSON.parse(row.before) as Record<string, unknown>) : null,
      after: row.after ? (JSON.parse(row.after) as Record<string, unknown>) : null,
    }));
  }

  async search(filter: AuditLogFilter): Promise<AuditLogPage> {
    const conditions = ["tenant_id = ?"];
    const args: unknown[] = [filter.tenantId];
    if (filter.kind !== undefined) {
      conditions.push("kind = ?");
      args.push(filter.kind);
    }
    if (filter.actorUserId !== undefined) {
      conditions.push("actor_user_id = ?");
      args.push(filter.actorUserId);
    }
    if (filter.target !== undefined) {
      conditions.push("(target = ? OR instr(COALESCE(before, ''), ?) > 0 OR instr(COALESCE(after, ''), ?) > 0)");
      args.push(filter.target, filter.target, filter.target);
    }
    if (filter.from !== undefined) {
      conditions.push("at >= ?");
      args.push(filter.from);
    }
    if (filter.to !== undefined) {
      conditions.push("at <= ?");
      args.push(filter.to);
    }
    const where = conditions.join(" AND ");
    const counted = await this.db
      .prepare(`SELECT COUNT(*) AS total FROM action_log WHERE ${where}`)
      .bind(...args)
      .first<{ total: number }>();
    const rows = (
      await this.db
        .prepare(
          `SELECT id,kind,target,at,before,after,actor_user_id AS actorUserId,actor_name AS actorName FROM action_log WHERE ${where} ORDER BY at DESC, rowid DESC LIMIT ? OFFSET ?`,
        )
        .bind(...args, filter.limit, filter.offset)
        .all<ActionLogRow>()
    ).results;
    const [actors, kinds] = await Promise.all([
      this.db.prepare("SELECT DISTINCT actor_user_id AS userId, actor_name AS name FROM action_log WHERE tenant_id=? AND actor_user_id IS NOT NULL AND actor_name IS NOT NULL ORDER BY actor_name, actor_user_id").bind(filter.tenantId).all<{ userId: string; name: string }>(),
      this.db.prepare("SELECT DISTINCT kind FROM action_log WHERE tenant_id=? ORDER BY kind").bind(filter.tenantId).all<{ kind: string }>(),
    ]);
    return {
      items: rows.map((row): AuditLogEntry => ({
        id: row.id,
        kind: row.kind,
        target: row.target,
        at: row.at,
        actorUserId: row.actorUserId,
        actorName: row.actorName,
        before: parseStored(row.before),
        after: parseStored(row.after),
      })),
      total: counted?.total ?? 0,
      actors: actors.results,
      kinds: kinds.results.map((row) => row.kind),
    };
  }
}
