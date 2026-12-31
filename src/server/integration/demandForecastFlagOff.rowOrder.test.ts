import { env } from "cloudflare:test";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { basename } from "node:path";
import { createDeps } from "../composition";

type ImportMetaGlob = (pattern: string, options: { query: string; import: "default"; eager: true }) => Record<string, string>;
declare global { interface ImportMeta { glob: ImportMetaGlob } }
const migrations = import.meta.glob("../../../migrations/*.sql", { query: "?raw", import: "default", eager: true });
const fixtures = import.meta.glob("./flagOffRowOrder/*.json", { query: "?raw", import: "default", eager: true });
const tenantId = "T-SAMPLE";
const demandForecastEnabled = false;
const request = (path: string) => new Request(`https://test.local${path}`);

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
const endpointKey = (path: string) => path.replaceAll("/", "_").replace(/^_/, "");

describe("demandForecastEnabled=false row order of list responses", () => {
  const database = env.DB;

  beforeAll(async () => {
    await applyMigrations(database);
    await database.batch([
      database.prepare("INSERT INTO products (id,name,code,jan,department,condition,price,lead_time_days,safety_stock,target_stock,trade_term,market_price,market_source,market_date,returnable,return_deadline,tenant_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)").bind("P-ZZ2", "追加商品2", "C-ZZ2", "0000000000002", "本・コミック", "new", 1000, 7, 3, 10, "新刊委託", 900, "テスト", "2026-12-01", 1, "2026-12-25", tenantId),
      database.prepare("INSERT INTO products (id,name,code,jan,department,condition,price,lead_time_days,safety_stock,target_stock,trade_term,market_price,market_source,market_date,returnable,return_deadline,tenant_id) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)").bind("P-ZZ1", "追加商品1", "C-ZZ1", "0000000000001", "本・コミック", "new", 1100, 8, 4, 11, "新刊委託", 950, "テスト", "2026-12-01", 1, "2026-12-25", tenantId),
      database.prepare("DELETE FROM stock_snapshots WHERE tenant_id=? AND product_id='P-001' AND store_id IN ('S-001','S-002')").bind(tenantId),
    ]);
    await database.batch([
      database.prepare("INSERT INTO stock_snapshots (store_id,product_id,on_hand,in_transit,on_order,as_of,tenant_id) VALUES (?,?,?,?,?,?,?)").bind("S-002", "P-001", 22, 1, 0, "2026-12-20", tenantId),
      database.prepare("INSERT INTO stock_snapshots (store_id,product_id,on_hand,in_transit,on_order,as_of,tenant_id) VALUES (?,?,?,?,?,?,?)").bind("S-001", "P-001", 33, 0, 2, "2026-12-20", tenantId),
      database.prepare("INSERT INTO alerts (id,kind,product_id,store_id,status,created_at,tenant_id) VALUES (?,?,?,?,?,?,?)").bind("ZZ-ALERT-1", "stagnation", "P-002", "S-001", "未対応", "2026-12-20T00:00:00.000Z", tenantId),
      database.prepare("INSERT INTO alerts (id,kind,product_id,store_id,status,created_at,tenant_id) VALUES (?,?,?,?,?,?,?)").bind("AA-ALERT-2", "reorder-point-breach", "P-002", "S-001", "未対応", "2026-12-20T00:00:00.000Z", tenantId),
    ]);
  });

  const invoke = async (path: string, clock: string) => {
    vi.setSystemTime(new Date(clock));
    const response = await (await import("../adapter/http/router")).handleApi(request(path), createDeps({ DB: database, ASSETS: { fetch: async () => new Response() } }, tenantId), undefined, true, false, demandForecastEnabled);
    const body = await response.json();
    expect(response.status).toBe(200);
    return normalize(body);
  };

  it("pins list response row order", async () => {
    const cases = [
      ["/api/products", "2026-12-21T12:00:00.000Z"],
      ["/api/products/P-001", "2026-12-21T12:01:00.000Z"],
      ["/api/stores", "2026-12-21T12:02:00.000Z"],
      ["/api/alerts", "2026-12-21T12:03:00.000Z"],
      ["/api/orders", "2026-12-21T12:04:00.000Z"],
    ] as const;
    for (const [path, clock] of cases) {
      const actual = await invoke(path, clock);
      const fixture = Object.entries(fixtures).find(([name]) => basename(name, ".json") === endpointKey(path));
      expect(fixture).toBeDefined();
      expect(actual).toEqual(addNetTrendTerms(JSON.parse(fixture![1])));
    }
  });
});
