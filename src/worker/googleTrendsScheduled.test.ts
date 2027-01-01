import { readFileSync } from "node:fs";
import * as trends from "../server/usecases/googleTrendsDailyFetch";
import { afterEach, describe, expect, it, vi } from "vitest";
import worker from "./index";
import { handleScheduledTenantDataDeletion } from "./scheduled";

vi.mock("../server/usecases/googleTrendsDailyFetch", async (importOriginal) => ({ ...await importOriginal<typeof import("../server/usecases/googleTrendsDailyFetch")>(), runGoogleTrendsDailyPost: vi.fn(), runGoogleTrendsDailyReceive: vi.fn() }));

vi.mock("./scheduled", () => ({ handleScheduledTenantDataDeletion: vi.fn() }));

vi.mock("../server/usecases/googleTrendsFailureNotice", () => ({ sendGoogleTrendsDailyFailureNotice: vi.fn(async () => undefined) }));

const scheduledTime = Date.parse("2026-12-30T03:00:00Z");
const controller = (cron: string) => ({ cron, scheduledTime, noRetry: () => {} });
const assets = { fetch: async () => new Response() };

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.clearAllMocks(); });

describe("scheduled dispatch", () => {
  it("runs tenant data deletion at 18:00 UTC with the scheduled time", async () => {
    const fetch = vi.fn(); vi.stubGlobal("fetch", fetch);
    const env = { DB: {} as D1Database, ASSETS: assets, DATAFORSEO_LOGIN: "login", DATAFORSEO_PASSWORD: "password" };
    await worker.scheduled(controller("0 18 * * *"), env);
    expect(handleScheduledTenantDataDeletion).toHaveBeenCalledExactlyOnceWith(env, new Date(scheduledTime));
    expect(trends.runGoogleTrendsDailyPost).not.toHaveBeenCalled();
    expect(trends.runGoogleTrendsDailyReceive).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    ["0 3 * * *", "post"],
    ["0 4 * * *", "receive"],
  ])("dispatches %s to %s only", async (cron, phase) => {
    const fetch = vi.fn(); vi.stubGlobal("fetch", fetch);
    const env = { DB: {} as D1Database, ASSETS: assets, DATAFORSEO_LOGIN: "login", DATAFORSEO_PASSWORD: "password" };
    await worker.scheduled(controller(cron), env);
    expect(handleScheduledTenantDataDeletion).not.toHaveBeenCalled();
    expect(phase === "post" ? trends.runGoogleTrendsDailyPost : trends.runGoogleTrendsDailyReceive).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ db: env.DB, fetch, login: "login", password: "password" }), new Date(scheduledTime));
    expect(phase === "post" ? trends.runGoogleTrendsDailyReceive : trends.runGoogleTrendsDailyPost).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("declares exactly the three scheduled crons", () => {
    const config = JSON.parse(readFileSync("wrangler.jsonc", "utf8"));
    expect(config.triggers.crons).toEqual(["0 18 * * *", "0 3 * * *", "0 4 * * *"]);
  });

  it.each(["0 3 * * *", "0 4 * * *"].flatMap(cron => [
    { DATAFORSEO_LOGIN: undefined, DATAFORSEO_PASSWORD: "password" },
    { DATAFORSEO_LOGIN: "", DATAFORSEO_PASSWORD: "password" },
    { DATAFORSEO_LOGIN: "login", DATAFORSEO_PASSWORD: undefined },
    { DATAFORSEO_LOGIN: "login", DATAFORSEO_PASSWORD: "" },
  ].map(credentials => ({ cron, credentials }))))("does not access D1 or network at $cron with missing credentials", async ({ cron, credentials }) => {
    const prepare = vi.fn();
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    await worker.scheduled(controller(cron), { DB: { prepare } as unknown as D1Database, ASSETS: assets, ...credentials });
    expect(prepare).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
    expect(handleScheduledTenantDataDeletion).not.toHaveBeenCalled();
  });
});
