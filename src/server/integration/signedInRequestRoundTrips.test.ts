import { env } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import worker from "../../worker/index";
import { hashSessionToken } from "../domain/session";

type ReadResult<T> = { results: T[] };
type RoundTripStats = { count: number };

const migrations = import.meta.glob("../../../migrations/*.sql", { query: "?raw", import: "default", eager: true });
const tenantId = "T-SAMPLE";
const scopeRootId = "OU-ROUNDTRIP-SCOPE";
const scopeStoreId = "S-ROUNDTRIP-SCOPE";
const tenantUserId = "ROUNDTRIP-TENANT-USER";
const scopedUserId = "ROUNDTRIP-SCOPED-USER";
const superAdminId = "ROUNDTRIP-SUPER-ADMIN";
const disabledUserId = "ROUNDTRIP-DISABLED-USER";

const request = (path: string, headers: HeadersInit = {}) => new Request(`https://test.local${path}`, { headers });

const applyMigrations = async (database: D1Database) => {
  for (const sql of Object.entries(migrations).sort(([left], [right]) => left.localeCompare(right)).map(([, value]) => value)) {
    const statements = sql.split(";").map(value => value.trim()).filter(Boolean);
    for (let index = 0; index < statements.length; index += 50) await database.batch(statements.slice(index, index + 50).map(statement => database.prepare(statement)));
  }
};

const countedDatabase = (database: D1Database, stats: RoundTripStats): D1Database => {
  const countedStatement = (statement: D1PreparedStatement): D1PreparedStatement => ({
    bind: (...args: unknown[]) => countedStatement(statement.bind(...args)),
    all: async <T>(...args: [] | [{ columnNames?: boolean }]) => { void args; stats.count++; return await statement.all<T>() as ReadResult<T>; },
    first: async <T>() => { stats.count++; return await statement.first<T>(); },
    run: async () => { stats.count++; return await statement.run(); },
    raw: async <T>(...args: [] | [{ columnNames?: boolean }]) => { stats.count++; const raw = statement as D1PreparedStatement & { raw: <R>(options?: { columnNames?: boolean }) => Promise<R[]> }; return args.length ? await raw.raw<T>(args[0]) : await raw.raw<T>(); },
  } as D1PreparedStatement);
  return {
    ...database,
    prepare: (sql: string) => countedStatement(database.prepare(sql)),
    batch: async (statements: D1PreparedStatement[]) => { stats.count++; return await database.batch(statements); },
    exec: async (sql: string) => { stats.count++; return await (database as D1Database & { exec: (value: string) => Promise<unknown> }).exec(sql); },
  } as D1Database;
};

const sessionCookie = async (token: string, userId: string) => {
  await env.DB.prepare("INSERT OR REPLACE INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)").bind(await hashSessionToken(token), userId, "2099-01-01T00:00:00.000Z").run();
  return `session=${token}`;
};

const invoke = async (path: string, cookie: string, stats: RoundTripStats, extraHeaders: HeadersInit = {}) => {
  const response = await worker.fetch(request(path, { ...extraHeaders, cookie }), { DB: countedDatabase(env.DB, stats), ASSETS: { fetch: async () => new Response() } });
  return { response, body: await response.json() as unknown };
};

describe("signed-in request D1 round trips", () => {
  let tenantCookie = "";
  let superAdminCookie = "";

  beforeAll(async () => {
    await applyMigrations(env.DB);
    await env.DB.prepare("INSERT OR IGNORE INTO org_units (id, tenant_id, parent_id, name, kind) VALUES (?, ?, ?, ?, ?)").bind(scopeRootId, tenantId, "OU-T-SAMPLE", "Round trip scope", "店舗").run();
    await env.DB.prepare("INSERT OR IGNORE INTO stores (id, name, tenant_id, org_unit_id) VALUES (?, ?, ?, ?)").bind(scopeStoreId, "Round trip store", tenantId, scopeRootId).run();
    await env.DB.prepare("INSERT OR IGNORE INTO users (id, display_name, password_hash, disabled_at, role_id, tenant_id) VALUES (?, ?, ?, NULL, ?, ?), (?, ?, ?, NULL, ?, ?), (?, ?, ?, NULL, ?, NULL), (?, ?, ?, ?, ?, ?)")
      .bind(tenantUserId, "Round trip tenant administrator", "hash", "owner", tenantId, scopedUserId, "Round trip scoped user", "hash", "field-staff", tenantId, superAdminId, "Round trip super admin", "hash", "super-admin", disabledUserId, "Round trip disabled user", "hash", "2026-12-20T00:00:00.000Z", "field-staff", tenantId).run();
    await env.DB.prepare("INSERT OR REPLACE INTO user_org_units (user_id, org_unit_id) VALUES (?, ?), (?, ?)").bind(tenantUserId, scopeRootId, scopedUserId, scopeRootId).run();
    tenantCookie = await sessionCookie("roundtrip-tenant-token", tenantUserId);
    superAdminCookie = await sessionCookie("roundtrip-super-admin-token", superAdminId);
    await env.DB.prepare("INSERT OR REPLACE INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)").bind(await hashSessionToken("roundtrip-expired-token"), tenantUserId, "2020-01-01T00:00:00.000Z").run();
  });

  it.each([
    { name: "no cookie", cookie: "" },
    { name: "unknown token", cookie: "session=roundtrip-unknown-token" },
    { name: "expired session", cookie: "session=roundtrip-expired-token" },
    { name: "disabled user", cookie: "session=roundtrip-disabled-token" },
  ])("returns 401 for $name", async ({ cookie }) => {
    if (cookie.includes("disabled")) await env.DB.prepare("INSERT OR REPLACE INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)").bind(await hashSessionToken("roundtrip-disabled-token"), disabledUserId, "2099-01-01T00:00:00.000Z").run();
    const result = await invoke("/api/org-units", cookie, { count: 0 });
    expect(result.response.status).toBe(401);
    expect(result.body).toEqual({ error: "ログインが必要です" });
  });

  it.each([
    { name: "tenant user", cookie: () => tenantCookie, headers: {} as Record<string, string> },
    { name: "cross-tenant super admin", cookie: () => superAdminCookie, headers: { "x-tenant-id": tenantId } },
  ])("returns 404 for /api/session with a valid $name session in at most 2 D1 round trips", async ({ cookie, headers }) => {
    const stats = { count: 0 };
    const result = await invoke("/api/session", cookie(), stats, headers);
    expect(result.response.status).toBe(404);
    expect(result.body).toEqual({ error: "Not found" });
    console.log(`ROUND_TRIPS GET /api/session ${stats.count}`);
    expect(stats.count).toBeLessThanOrEqual(2);
  });

  it("keeps tenant administrator org-unit status and tenant-wide body within 3 D1 round trips", async () => {
    const expectedTenantUnits = await env.DB.prepare("SELECT id FROM org_units WHERE tenant_id = ?").bind(tenantId).all<{ id: string }>();
    const stats = { count: 0 };
    const result = await invoke("/api/org-units", tenantCookie, stats);
    expect(result.response.status).toBe(200);
    const units = result.body as Array<{ id: string; tenantId: string }>;
    expect(units.every(unit => unit.tenantId === tenantId)).toBe(true);
    expect(units).toHaveLength(expectedTenantUnits.results.length);
    expect(units.some(unit => unit.id === scopeRootId)).toBe(true);
    console.log(`ROUND_TRIPS GET /api/org-units ${stats.count}`);
    expect(stats.count).toBeLessThanOrEqual(3);
  });

  it("keeps tenant administrator user status and scoped body within 4 D1 round trips", async () => {
    const stats = { count: 0 };
    const result = await invoke("/api/users", tenantCookie, stats);
    expect(result.response.status).toBe(200);
    expect(result.body).toEqual([
      { id: tenantUserId, displayName: "Round trip tenant administrator", tenantId, roleId: "owner", orgUnitIds: [scopeRootId], disabled: false },
      { id: scopedUserId, displayName: "Round trip scoped user", tenantId, roleId: "field-staff", orgUnitIds: [scopeRootId], disabled: false },
    ]);
    console.log(`ROUND_TRIPS GET /api/users ${stats.count}`);
    expect(stats.count).toBeLessThanOrEqual(4);
  });
});
