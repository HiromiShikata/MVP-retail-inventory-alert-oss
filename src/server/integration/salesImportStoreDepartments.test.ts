import { env } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import { smaregiSalesCsv } from "../domain/__fixtures__/import/smaregiSales";
import { handleApi } from "../adapter/http/router";
import { createDeps } from "../composition";

type MigrationMap = Record<string, string>;
declare global { interface ImportMeta { glob: (pattern: string, options: { query: string; import: "default"; eager: true }) => MigrationMap; } }

const migrations = import.meta.glob("../../../migrations/*.sql", { query: "?raw", import: "default", eager: true });
const database = env.DB;
const tenantId = "T-INTEGRATION-STORE-DEPARTMENTS";
const request = (path: string, init?: RequestInit) => new Request(`https://test.local${path}`, init);
const deps = () => createDeps({ DB: database, ASSETS: { fetch: async () => new Response() } }, tenantId);
const importSales = (csv: string) => handleApi(request("/api/imports", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind: "sales", csv }) }), deps());
const gameSalesCsv = smaregiSalesCsv.replaceAll("TX-", "TX-GAME-").replaceAll(",本,", ",ゲーム,");

const applyMigrations = async () => {
  for (const sql of Object.entries(migrations).sort(([left], [right]) => left.localeCompare(right)).map(([, value]) => value)) {
    const statements = sql.split(";").map((value) => value.trim()).filter(Boolean);
    for (let index = 0; index < statements.length; index += 50)
      await database.batch(statements.slice(index, index + 50).map((statement) => database.prepare(statement)));
  }
};

describe("D1 sales import store departments", () => {
  beforeAll(applyMigrations);

  it("returns imported departments for a new store and keeps later additions idempotent", async () => {
    const first = await importSales(smaregiSalesCsv);
    expect(first.status).toBe(200);
    expect(await first.json()).toMatchObject({ inserted: 2, duplicates: 0 });

    const firstStores = await (await handleApi(request("/api/stores"), deps())).json() as { name: string; departments: string[] }[];
    expect(firstStores.find((store) => store.name === "STORE-A")?.departments).toEqual(["本・コミック"]);

    const second = await importSales(gameSalesCsv);
    expect(second.status).toBe(200);
    expect(await second.json()).toMatchObject({ inserted: 2, duplicates: 0 });

    const secondStores = await (await handleApi(request("/api/stores"), deps())).json() as { name: string; departments: string[] }[];
    expect(secondStores.find((store) => store.name === "STORE-A")?.departments).toEqual(["本・コミック", "ゲーム（新品）"]);

    const repeated = await importSales(gameSalesCsv);
    expect(repeated.status).toBe(200);
    expect(await repeated.json()).toMatchObject({ inserted: 0, duplicates: 2 });

    const repeatedStores = await (await handleApi(request("/api/stores"), deps())).json() as { name: string; departments: string[] }[];
    expect(repeatedStores.find((store) => store.name === "STORE-A")?.departments).toEqual(["本・コミック", "ゲーム（新品）"]);
  });
});
