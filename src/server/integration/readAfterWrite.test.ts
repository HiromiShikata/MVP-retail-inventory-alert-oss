import { env } from "cloudflare:test";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { createDeps } from "../composition";
import { handleApi } from "../adapter/http/router";
import { scopeDeps } from "../adapter/http/scopedDeps";
import type { AccessContext } from "../usecases/accessContext";
import type { Deps } from "../usecases/ports";
import { recomputeAlerts } from "../usecases/alerts";

type ImportMetaGlob = (pattern: string, options: { query: string; import: "default"; eager: true }) => Record<string, string>;
declare global { interface ImportMeta { glob: ImportMetaGlob } }
const migrations = import.meta.glob("../../../migrations/*.sql", { query: "?raw", import: "default", eager: true });
const tenantId = "T-SAMPLE";
const storeId = "S-001";
const productId = "P-001";
const jan = "9780000003218";
const request = (path: string, init?: RequestInit) => new Request(`https://test.local${path}`, init);

const applyMigrations = async (database: D1Database) => {
  for (const sql of Object.entries(migrations).sort(([left], [right]) => left.localeCompare(right)).map(([, value]) => value)) {
    const statements = sql.split(";").map(value => value.trim()).filter(Boolean);
    for (let index = 0; index < statements.length; index += 50)
      await database.batch(statements.slice(index, index + 50).map(statement => database.prepare(statement)));
  }
};

const importStock = async (deps: Deps, onHand: number) => {
  const csv = `jan,store,date,onHand,quantity\n${jan},${storeId},2026-12-20,${onHand},0`;
  return handleApi(request("/api/imports", {
    method: "POST",
    body: JSON.stringify({
      kind: "stock",
      csv,
      mapping: { jan: "jan", store: "store", date: "date", onHand: "onHand", quantity: "quantity" },
    }),
    headers: { "content-type": "application/json" },
  }), deps);
};

describe("D1 read-after-write behavior", () => {
  const database = env.DB;

  beforeAll(async () => {
    await applyMigrations(database);
  });

  it("returns an upserted stock row from filtered and unfiltered reads", async () => {
    vi.setSystemTime(new Date("2026-12-21T12:00:00.000Z"));
    const deps = createDeps(env, tenantId);
    await deps.products.list();
    await deps.stock.upsert({ storeId, productId, onHand: 987654, inTransit: 4, onOrder: 5, asOf: "2026-12-21" });
    expect((await deps.stock.list(storeId, productId)).find(row => row.storeId === storeId && row.productId === productId)?.onHand).toBe(987654);
    expect((await deps.stock.list()).find(row => row.storeId === storeId && row.productId === productId)?.onHand).toBe(987654);
  });

  it("returns an upserted sale row from an unfiltered read", async () => {
    vi.setSystemTime(new Date("2026-12-21T12:01:00.000Z"));
    const deps = createDeps(env, tenantId);
    await deps.products.list();
    await deps.sales.upsert({ storeId, productId, soldOn: "2026-12-20", quantity: 555 });
    expect((await deps.sales.list()).find(row => row.storeId === storeId && row.productId === productId && row.soldOn === "2026-12-20")?.quantity).toBe(555);
  });

  it("reflects an HTTP stock import in the same instance's alert summary and stock read", async () => {
    vi.setSystemTime(new Date("2026-12-21T12:02:00.000Z"));
    const deps = createDeps(env, tenantId);
    await deps.stock.upsert({ storeId, productId, onHand: 3, inTransit: 0, onOrder: 2, asOf: "2026-12-17" });
    const response = await importStock(deps, 987654);
    expect(response.status).toBe(200);
    const summary = await handleApi(request("/api/alerts/summary"), deps);
    expect(summary.status).toBe(200);
    const freshSummary = await handleApi(request("/api/alerts/summary"), createDeps(env, tenantId));
    expect(await summary.json()).toEqual(await freshSummary.json());
    expect((await deps.stock.list(storeId, productId)).find(row => row.storeId === storeId && row.productId === productId)?.onHand).toBe(987654);
  });

  it("keeps scoped stock and alert summary reads current after an import", async () => {
    vi.setSystemTime(new Date("2026-12-21T12:02:30.000Z"));
    const deps = createDeps(env, tenantId);
    const access: AccessContext = {
      user: { id: "scoped-user", displayName: "Scoped user", roleId: "scoped-admin", roleName: "Scoped admin" },
      permissions: [ "data-import"],
      tenantId,
      visibleNodeIds: new Set(["OU-S-001"]),
      placement: {
        storeNodeIds: new Map([[storeId, "OU-S-001"]]),
        departmentNodeIds: new Map(),
      },
    };
    const scoped = scopeDeps(deps, access);
    await scoped.stock.upsert({ storeId, productId, onHand: 3, inTransit: 0, onOrder: 2, asOf: "2026-12-17" });
    await scoped.stock.list();
    const response = await importStock(scoped, 987654);
    expect(response.status).toBe(200);
    expect((await scoped.stock.list(storeId, productId)).find(row => row.storeId === storeId && row.productId === productId)?.onHand).toBe(987654);
    expect((await scoped.stock.list()).find(row => row.storeId === storeId && row.productId === productId)?.onHand).toBe(987654);

    const summary = await handleApi(request("/api/alerts/summary"), scoped);
    const freshSummary = await handleApi(request("/api/alerts/summary"), scopeDeps(createDeps(env, tenantId), access));
    expect(await summary.json()).toEqual(await freshSummary.json());
  });

  it("recomputes imported stock alerts from current rows", async () => {
    vi.setSystemTime(new Date("2026-12-21T12:03:00.000Z"));
    const deps = createDeps(env, tenantId);
    await deps.stock.upsert({ storeId, productId, onHand: 3, inTransit: 0, onOrder: 2, asOf: "2026-12-17" });
    await database.prepare("DELETE FROM alerts WHERE tenant_id=? AND store_id=? AND product_id=?").bind(tenantId, storeId, productId).run();
    const response = await importStock(deps, 987654);
    expect(response.status).toBe(200);
    await recomputeAlerts(deps, undefined, true);
    const sameInstanceKinds = (await deps.alerts.list(storeId)).filter(alert => alert.productId === productId).map(alert => alert.kind).sort();
    const freshDeps = createDeps(env, tenantId);
    await recomputeAlerts(freshDeps, undefined, true);
    const freshInstanceKinds = (await freshDeps.alerts.list(storeId)).filter(alert => alert.productId === productId).map(alert => alert.kind).sort();
    expect(sameInstanceKinds).toEqual(freshInstanceKinds);
  });
});
