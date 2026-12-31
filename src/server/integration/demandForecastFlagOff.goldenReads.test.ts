import { env } from "cloudflare:test";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { basename } from "node:path";
import { buildUserUpsertSql } from "../../../scripts/user-upsert";
import { hashPassword } from "../domain/passwordHash";
import worker from "../../worker/index";
import { createDeps } from "../composition";

type ImportMetaGlob = (pattern: string, options: { query: string; import: "default"; eager: true }) => Record<string, string>;
declare global { interface ImportMeta { glob: ImportMetaGlob } }
const migrations = import.meta.glob("../../../migrations/*.sql", { query: "?raw", import: "default", eager: true });
const golden = import.meta.glob("./flagOffGoldenReads/*.json", { query: "?raw", import: "default", eager: true });
const tenantId = "T-SAMPLE";
const demandForecastEnabled = false;
const request = (path: string, init?: RequestInit) => new Request(`https://test.local${path}`, init);

const applyMigrations = async (database: D1Database) => {
  for (const sql of Object.entries(migrations).sort(([left], [right]) => left.localeCompare(right)).map(([, value]) => value)) {
    const statements = sql.split(";").map(value => value.trim()).filter(Boolean);
    for (let index = 0; index < statements.length; index += 50) {
      await database.batch(statements.slice(index, index + 50).map(statement => database.prepare(statement)));
    }
  }
};

const normalize = (value: unknown) => {
  let text = JSON.stringify(value);
  let index = 0;
  text = text.replace(/[0-9a-f]{8}-[0-9a-f-]{27,}/gi, () => `UUID-${index++}`);
  return JSON.parse(text) as unknown;
};
const addNetTrendTerms = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(addNetTrendTerms);
  if (!value || typeof value !== "object") return value;
  const record = value as Record<string, unknown>;
  const normalized = Object.fromEntries(Object.entries(record).map(([key, entry]) => [key, addNetTrendTerms(entry)]));
  if (typeof record.id === "string" && typeof record.name === "string" && "department" in record && "condition" in record) {
    normalized.netTrendTerm = record.name.includes("PS5") ? "サンプル商品A" : null;
  }
  return normalized;
};
const endpointKey = (path: string) => path.replaceAll("/", "_").replace(/^_/, "").replaceAll("?", "_").replaceAll("=", "-");

describe("demandForecastEnabled=false golden D1 response bodies", () => {
  const database = env.DB;
  let cookie = "";
  beforeAll(async () => {
    await applyMigrations(database);
    await database.prepare(buildUserUpsertSql("golden-reads-user", "Golden reads", await hashPassword("golden-reads-password"), "scoped-admin", tenantId, ["OU-S-001"])).run();
    const allowLogin = { limit: async () => ({ success: true }) };
    const login = await worker.fetch(request("/api/auth/login", { method: "POST", body: JSON.stringify({ userId: "golden-reads-user", password: "golden-reads-password" }), headers: { "content-type": "application/json" } }), { DB: database, ASSETS: { fetch: async () => new Response() }, LOGIN_IP_USER_LIMITER: allowLogin, LOGIN_IP_LIMITER: allowLogin });
    cookie = login.headers.get("set-cookie")!.split(";")[0];
  });

  const invoke = async (path: string, clock?: string) => {
    const clocks: Record<string, string> = {
      "/api/products": "2026-12-21T12:00:00.000Z",
      "/api/products/P-001": "2026-12-21T12:01:00.000Z",
      "/api/stores": "2026-12-21T12:02:00.000Z",
      "/api/alerts/summary": "2026-12-21T12:03:00.000Z",
      "/api/alerts/summary?storeId=S-002": "2026-12-21T12:04:00.000Z",
      "/api/alerts": "2026-12-21T12:05:00.000Z",
      "/api/overview": "2026-12-21T12:06:00.000Z",
      "/api/orders": "2026-12-21T12:07:00.000Z",
      "/api/vouchers": "2026-12-21T12:08:00.000Z",
    };
    vi.setSystemTime(new Date(clock ?? clocks[path]));
    const init = path === "/api/overview" ? { headers: { cookie } } : undefined;
    const response = path === "/api/overview"
      ? await worker.fetch(request(path, init), { DB: database, ASSETS: { fetch: async () => new Response() } })
      : await (await import("../adapter/http/router")).handleApi(request(path), (await import("../composition")).createDeps({ DB: database, ASSETS: { fetch: async () => new Response() } }, tenantId), undefined, true, false, demandForecastEnabled);
    const body = await response.json();
    expect(response.status).toBe(200);
    return body;
  };

  it("pins current JSON response bodies in a fixed order", async () => {
    const cases: Array<string | { path: string; fixture?: string; clock?: string; setup?: () => Promise<void> }> = [
      "/api/products", "/api/products/P-001", "/api/stores", "/api/alerts/summary", "/api/alerts/summary?storeId=S-002", "/api/alerts", "/api/overview", "/api/orders", "/api/vouchers",
      {
        path: "/api/alerts/summary?storeId=S-002",
        fixture: "api_alerts_summary_storeId-S-002_older-sales",
        clock: "2026-12-21T12:09:00.000Z",
        setup: async () => {
          const deps = createDeps({ DB: database, ASSETS: { fetch: async () => new Response() } }, tenantId);
          await deps.sales.upsert({ storeId: "S-002", productId: "P-003", soldOn: "2024-03-01", quantity: 7 });
          const existing = await database.prepare("SELECT quantity FROM sales_daily WHERE store_id=? AND product_id=? AND sold_on=? AND tenant_id=?").bind("S-002", "P-003", "2026-11-15", tenantId).first<{ quantity: number }>();
          await deps.sales.upsert({ storeId: "S-002", productId: "P-003", soldOn: "2026-11-15", quantity: (existing?.quantity ?? 0) + 3 });
        },
      },
      {
        path: "/api/alerts/summary?storeId=S-001",
        fixture: "api_alerts_summary_storeId-S-001",
        clock: "2026-12-21T12:10:00.000Z",
        setup: async () => {
          await database.prepare("DELETE FROM stock_snapshots WHERE tenant_id=? AND store_id='S-001' AND product_id='P-002'").bind(tenantId).run();
        },
      },
      {
        path: "/api/alerts/summary",
        fixture: "api_alerts_summary_after-no-stock",
        clock: "2026-12-21T12:11:00.000Z",
      },
    ];
    for (const entry of cases) {
      if (typeof entry === "object" && entry.setup) await entry.setup();
      const path = typeof entry === "string" ? entry : entry.path;
      const fixture = typeof entry === "string" ? endpointKey(path) : entry.fixture!;
      const actual = normalize(await invoke(path, typeof entry === "string" ? undefined : entry.clock));
      const file = Object.entries(golden).find(([name]) => basename(name, ".json") === fixture);
      expect(file).toBeDefined();
      expect(actual).toEqual(addNetTrendTerms(JSON.parse(file![1])));
    }
  });
});
