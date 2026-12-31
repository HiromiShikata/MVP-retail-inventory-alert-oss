import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import type { Alert } from "../../domain/types";
import { D1Deps } from "./index";

const tenantId = "T-ALERT-EQUIVALENCE";
const createDatabase = () => {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("CREATE TABLE alerts(id TEXT PRIMARY KEY,kind TEXT,product_id TEXT,store_id TEXT,status TEXT,created_at TEXT,tenant_id TEXT)");
  sqlite.exec("INSERT INTO alerts VALUES('existing','stagnation','P','S','未対応','2026-12-23','T-ALERT-EQUIVALENCE'),('other-tenant','stagnation','P','S','未対応','2026-12-23','T-OTHER')");
  const statements: { sql: string; parameters: unknown[] }[] = [];
  const database = { prepare(sql: string) {
    return { bind(...parameters: (string | number | null)[]) {
      statements.push({ sql, parameters });
      return { run: async () => sqlite.prepare(sql).run(...parameters) };
    } };
  } } as unknown as D1Database;
  return { sqlite, database, statements };
};

const originalInsert = (sqlite: DatabaseSync, alerts: Alert[]) => {
  for (let index = 0; index < alerts.length; index += 10) {
    const rows = alerts.slice(index, index + 10);
    sqlite.prepare(`INSERT INTO alerts (id,kind,product_id,store_id,status,created_at,tenant_id) VALUES ${rows.map(() => "(?,?,?,?,?,?,?)").join(",")}`)
      .run(...rows.flatMap((alert) => [alert.id, alert.kind, alert.productId, alert.storeId, alert.status, alert.createdAt, tenantId]));
  }
};

describe("D1 derived-alert insertion equivalence", () => {
  it.each([0, 1, 10, 11, 100, 101, 790])("preserves every stored field and row order for %i alerts", async (count) => {
    const actual = createDatabase();
    const original = createDatabase();
    try {
      const inserted: Alert[] = Array.from({ length: count }, (_, index) => ({
        id: `A-${index}`,
        kind: index % 2 ? "stagnation" : "shortage-risk",
        productId: `P-${index}-'"\\漫画`,
        storeId: `S-${index % 7}`,
        status: "未対応",
        createdAt: "2026-12-23T12:00:00.000Z",
      }));
      const before = structuredClone(inserted);
      await new D1Deps(actual.database, tenantId).alerts.applyDerivedChanges(["existing", "other-tenant", "absent"], inserted);
      original.sqlite.prepare("DELETE FROM alerts WHERE tenant_id=? AND id IN (?,?,?)").run(tenantId, "existing", "other-tenant", "absent");
      originalInsert(original.sqlite, inserted);
      expect(actual.sqlite.prepare("SELECT rowid,* FROM alerts ORDER BY rowid").all()).toEqual(original.sqlite.prepare("SELECT rowid,* FROM alerts ORDER BY rowid").all());
      expect(inserted).toEqual(before);
      const inserts = actual.statements.filter((statement) => statement.sql.startsWith("INSERT"));
      expect(inserts).toHaveLength(Math.ceil(count / 100));
      expect(inserts.every((statement) => statement.parameters.length === 2)).toBe(true);
    } finally {
      actual.sqlite.close();
      original.sqlite.close();
    }
  });
});
